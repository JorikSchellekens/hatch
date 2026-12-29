package dev.hatch.runtime

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import org.json.JSONArray
import org.json.JSONObject
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream

/** What went wrong with the place backups go to, in the codes packages/bare/src/backup uses. */
class PlaceException(val code: String, message: String) : IOException(message)

/**
 * Where backups are kept, reached through Android's file picker (SPEC 13): a folder
 * the person picked, or two files (Google Drive gives apps single files, not
 * folders). The backup job (packages/bare/src/backup/stores.js) asks for each step
 * by name; this is all of it that needs Android.
 */
class BackupPlace(context: Context, private val folder: Uri?, private val files: List<Uri>) {
  private val resolver: ContentResolver = context.contentResolver
  /** Names in a folder by document id: asking a cloud app again for each object would take long. */
  private val seen = HashMap<String, HashMap<String, String>>()
  private var out: Pair<ParcelFileDescriptor, FileOutputStream>? = null
  private var input: InputStream? = null
  private val chunk = ByteArray(1024 * 1024)

  /** One request. The answer is JSON, or bytes. */
  fun answer(m: JSONObject, bytes: ByteArray?): Any? = try {
    when (val op = m.optString("op")) {
      "list" -> if (m.isNull("set")) sets() else objects(m.getString("set"))
      "put" -> put(m.getString("set"), m.getString("name"), bytes ?: ByteArray(0))
      "get" -> stream(m.getString("set"), m.getString("name")).use { it.readBytes() }
      "del" -> del(m.getString("set"), m.getString("name"))
      "size" -> size(file(m))
      "begin" -> begin(file(m))
      "write" -> out!!.second.write(bytes ?: ByteArray(0))
      "end" -> end()
      "open" -> {
        input?.close()
        input = resolver.openInputStream(file(m)) ?: throw gone()
        null
      }
      "read" -> next()
      else -> throw PlaceException("BAD_CALL", "Unknown step $op")
    }.let { if (it == Unit) null else it }
  } catch (e: PlaceException) {
    throw e
  } catch (e: Exception) {
    throw PlaceException(if (full(e)) "NO_SPACE" else if (reachable()) "NOT_WRITTEN" else "NO_PLACE", "${m.optString("op")}: ${e.message}")
  }

  fun close() {
    runCatching { out?.second?.close() }
    runCatching { out?.first?.close() }
    runCatching { input?.close() }
  }

  // ---- a folder ----

  private fun gone() = PlaceException("NO_PLACE", "The place for backups is not there")

  private fun full(e: Throwable): Boolean = generateSequence(e) { it.cause }.any { it.message?.contains("ENOSPC") == true || it.message?.contains("No space") == true }

  /** Whether the place still answers: a removed folder, a removed app or a taken-back permission does not. */
  private fun reachable(): Boolean = try {
    val uri = folder?.let { DocumentsContract.buildDocumentUriUsingTree(it, DocumentsContract.getTreeDocumentId(it)) } ?: files.first()
    resolver.query(uri, arrayOf(Document.COLUMN_DOCUMENT_ID), null, null, null)?.use { it.moveToFirst() } == true
  } catch (_: Exception) {
    false
  }

  private data class Entry(val id: String, val name: String, val dir: Boolean, val size: Long)

  private fun children(id: String): List<Entry> {
    val tree = folder ?: throw gone()
    val uri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id)
    val cols = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE)
    return (resolver.query(uri, cols, null, null, null) ?: throw gone()).use { c ->
      buildList {
        while (c.moveToNext()) add(Entry(c.getString(0), c.getString(1) ?: "", c.getString(2) == Document.MIME_TYPE_DIR, if (c.isNull(3)) -1 else c.getLong(3)))
      }
    }
  }

  private val rootId: String get() = DocumentsContract.getTreeDocumentId(folder ?: throw gone())

  /**
   * The folder the phones' folders are in: "Hatch backup" in the one that was picked,
   * or the picked one itself when it is that. To put back, people may also pick one
   * phone's own folder: it is then the only one, under the name ".".
   */
  private fun home(make: Boolean): String? {
    val here = children(rootId)
    here.firstOrNull { it.dir && it.name == FOLDER }?.let { return it.id }
    if (here.any { it.name == ABOUT } || here.any { d -> d.dir && children(d.id).any { it.name == ABOUT } } || nameOf(rootId) == FOLDER) return rootId
    return if (make) makeDir(rootId, FOLDER) else null
  }

  private val homeId: String? by lazy { home(false) }
  private val homeMade: String by lazy { home(true)!! }

  private fun nameOf(id: String): String? =
    resolver.query(DocumentsContract.buildDocumentUriUsingTree(folder!!, id), arrayOf(Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }

  private fun makeDir(parent: String, name: String): String {
    val uri = DocumentsContract.createDocument(resolver, DocumentsContract.buildDocumentUriUsingTree(folder!!, parent), Document.MIME_TYPE_DIR, name) ?: throw PlaceException("NOT_WRITTEN", "No folder could be made")
    return DocumentsContract.getDocumentId(uri)
  }

  private fun sets(): JSONArray {
    val id = homeId ?: return JSONArray()
    val here = children(id)
    return if (here.any { it.name == ABOUT }) JSONArray().put(".") else JSONArray(here.filter { it.dir }.map { it.name })
  }

  private fun dirOf(set: String, make: Boolean): String? {
    if (set == ".") return homeId
    val home = (if (make) homeMade else homeId) ?: return null
    return children(home).firstOrNull { it.dir && it.name == set }?.id ?: if (make) makeDir(home, set) else null
  }

  private val dirs = HashMap<String, String>()
  private fun dir(set: String, make: Boolean = false): String? = dirs[set] ?: dirOf(set, make)?.also { dirs[set] = it }

  private fun objects(set: String): JSONArray {
    val out = JSONArray()
    val names = HashMap<String, String>()
    for (e in dir(set)?.let { children(it) } ?: emptyList()) {
      if (e.dir) continue
      names[e.name] = e.id
      out.put(JSONObject().put("name", e.name).put("size", e.size))
    }
    seen[set] = names
    return out
  }

  private fun idOf(set: String, name: String): String? {
    if (seen[set] == null) objects(set)
    return seen[set]?.get(name)
  }

  private fun uri(id: String): Uri = DocumentsContract.buildDocumentUriUsingTree(folder ?: throw gone(), id)

  private fun put(set: String, name: String, bytes: ByteArray) {
    del(set, name)
    val parent = dir(set, true)!!
    val made = DocumentsContract.createDocument(resolver, uri(parent), "application/octet-stream", name) ?: throw PlaceException("NOT_WRITTEN", "$name could not be made")
    val id = DocumentsContract.getDocumentId(made)
    (resolver.openOutputStream(made, "w") ?: throw PlaceException("NOT_WRITTEN", "$name could not be opened")).use { it.write(bytes) }
    // Some places change a name that is taken or that they do not like: it would never be found again.
    if (nameOf(id) != name) {
      DocumentsContract.deleteDocument(resolver, made)
      throw PlaceException("NOT_WRITTEN", "$name got another name")
    }
    seen.getOrPut(set) { HashMap() }[name] = id
  }

  private fun stream(set: String, name: String): InputStream {
    val id = idOf(set, name) ?: throw PlaceException("MISSING", "$name is not there")
    return resolver.openInputStream(uri(id)) ?: throw gone()
  }

  private fun del(set: String, name: String) {
    val id = idOf(set, name) ?: return
    DocumentsContract.deleteDocument(resolver, uri(id))
    seen[set]?.remove(name)
  }

  // ---- files ----

  private fun file(m: JSONObject): Uri = files.getOrNull(m.getInt("file")) ?: throw gone()

  /** null: the app that keeps it does not say. */
  private fun size(uri: Uri): Long? = (resolver.query(uri, arrayOf(Document.COLUMN_SIZE), null, null, null) ?: throw gone()).use { c ->
    if (!c.moveToFirst()) throw gone()
    if (c.isNull(0)) null else c.getLong(0)
  }

  private fun begin(uri: Uri) {
    val fd = resolver.openFileDescriptor(uri, "wt") ?: throw gone()
    out = fd to FileOutputStream(fd.fileDescriptor)
  }

  private fun end() {
    val (fd, s) = out ?: return
    out = null
    s.flush()
    runCatching { fd.fileDescriptor.sync() } // a pipe to a cloud app has nothing to sync
    s.close()
    fd.close()
  }

  private fun next(): ByteArray {
    val s = input ?: return ByteArray(0)
    var n = 0
    while (n < chunk.size) {
      val r = s.read(chunk, n, chunk.size - n)
      if (r < 0) break
      n += r
    }
    if (n == 0) {
      s.close()
      input = null
    }
    return chunk.copyOf(n)
  }

  companion object {
    const val FOLDER = "Hatch backup"
    private const val ABOUT = "about.json"

    /** A picked place's name, for the person: "Documents", "hatch-1.hatchbackup". */
    fun label(context: Context, uri: Uri, tree: Boolean): String = try {
      val doc = if (tree) DocumentsContract.buildDocumentUriUsingTree(uri, DocumentsContract.getTreeDocumentId(uri)) else uri
      context.contentResolver.query(doc, arrayOf(Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: ""
    } catch (_: Exception) {
      ""
    }
  }
}
