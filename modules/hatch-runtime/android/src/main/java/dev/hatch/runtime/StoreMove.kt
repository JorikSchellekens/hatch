package dev.hatch.runtime

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.channels.FileChannel
import java.nio.file.StandardOpenOption

/**
 * Gives each app the secrets and databases it had before every app got a place of its own:
 * once, after the update. They were kept together, with nothing that says whose they are, so
 * who gets what is decided from the apps on the phone at that moment, and written down in
 * [record] before anything moves:
 * 1. Only one app can have used the library: everything in it is that app's, and moves to it.
 * 2. Else each of the person's own apps whose code names an item gets a copy of it. Two that
 *    used the same item each go on with what they had. An app from someone else gets nothing:
 *    its code is no proof, it may name another app's things on purpose. The old items stay
 *    where they are, out of every app's reach, and an own app that was there gets a copy when
 *    it asks for that very name: names made while running, a removed app that came back, or an
 *    app the person took over since (Unlock).
 *
 * A stop in the middle: every step looks at what is there and can be done again, no app
 * reads its place before [run] is through, and an old file goes only by renaming it. Plain
 * Java, so a test can stop it at every step.
 */
class StoreMove(private val files: File, private val secrets: Secrets, private val apps: () -> List<App>) {
  /** Every app that ever was on this phone. [code]: the built bundle, null when it is not there to read. */
  class App(val id: String, val received: Boolean, val code: String?)

  /** The one secure store. Names are what is written in it; [change] is all or nothing. */
  interface Secrets {
    fun names(): Set<String>
    fun has(name: String): Boolean
    /** Copies each first to its second, then takes [remove] out. */
    fun change(copy: List<Pair<String, String>>, remove: List<String>)
  }

  private enum class Kind(val library: String) { DATABASE("expo-sqlite"), SECRET("expo-secure-store") }

  private val stores = File(files, PrivateFiles.STORES)
  private val oldDatabases = File(files, SQLITE)
  private val record = File(stores, RECORD)
  @Volatile private var state: JSONObject? = null
  /** Called before each change to the disk or the store: a test stops there. */
  internal var before: () -> Unit = {}

  /** Does nothing after the first time. Throws when it could not finish: the next call goes on. */
  fun run() {
    if (state == null) synchronized(this) { if (state == null) state = finish() }
  }

  /** A restore from a backup that could not be put in place yet (RestoreActivity): what is here now is not what it will be. */
  private fun restoring(): Boolean = File(files, "hatch/restore.json").let { it.isFile && JSONObject(it.readText()).optString("step") in setOf("in", "out") }

  private fun finish(): JSONObject {
    if (restoring()) throw IOException("a restore is not finished")
    val plan = read() ?: decide().also(::write)
    if (plan.getBoolean("done")) return plan
    val gives = plan.getJSONArray("give")
    for (i in 0 until gives.length()) {
      val g = gives.getJSONObject(i)
      val item = g.getString("item")
      val to = strings(g.getJSONArray("to"))
      val move = g.getBoolean("move")
      if (g.getString("kind") == Kind.DATABASE.name) {
        for (end in ENDS) for (app in to) give(File(oldDatabases, item + end), File(databases(app), item + end), move)
      } else if (secrets.has(item)) {
        before()
        secrets.change(to.filter { !secrets.has(secret(it, item)) }.map { item to secret(it, item) }, if (move) listOf(item) else emptyList())
      }
    }
    // What nobody got is out of the way under a name no app can ask for. A restored backup from before
    // the move is decided about again, and what this phone kept is then not up for it.
    val left = oldSecrets()
    if (left.isNotEmpty()) {
      before()
      secrets.change(left.map { it to PARKED + it }, left)
    }
    write(plan.put("done", true))
    return plan
  }

  /** Where [app]'s databases are. */
  fun databases(app: String) = File(File(stores, app), SQLITE)

  /** The person's own [app] is about to use its database [path] (inside [databases]). */
  fun askDatabase(app: String, path: File) {
    run()
    if (path.exists()) return
    val item = path.relativeTo(databases(app)).path
    synchronized(this) {
      if (path.exists() || !File(oldDatabases, item).isFile || !mayAsk(app, Kind.DATABASE, item)) return
      for (end in ENDS) give(File(oldDatabases, item + end), File(path.path + end), false)
      asked(app, Kind.DATABASE, item)
    }
  }

  /** The person's own [app] is about to use a secret, kept before under one of [items]. */
  fun askSecret(app: String, items: List<String>) {
    run()
    if (items.none { secrets.has(PARKED + it) }) return
    synchronized(this) {
      for (item in items) {
        if (!secrets.has(PARKED + item) || !mayAsk(app, Kind.SECRET, item)) continue
        if (items.none { secrets.has(secret(app, it)) }) secrets.change(listOf(PARKED + item to secret(app, item)), emptyList())
        asked(app, Kind.SECRET, item)
      }
    }
  }

  /** Every secret of [app] goes. Its databases are files of its own (PrivateFiles.forget). */
  fun forget(app: String) {
    run()
    synchronized(this) { secrets.change(emptyList(), secrets.names().filter { it.startsWith(secret(app, "")) }) }
  }

  private fun mayAsk(app: String, kind: Kind, item: String) =
    state!!.let { app in strings(it.getJSONArray("apps")) && key(app, kind, item) !in strings(it.getJSONArray("asked")) }

  /** So that what the app deletes later does not come back. */
  private fun asked(app: String, kind: Kind, item: String) = state!!.let {
    it.getJSONArray("asked").put(key(app, kind, item))
    write(it)
  }

  // ---- who gets what ----

  private fun decide(): JSONObject {
    val gives = JSONArray()
    val asked = JSONArray()
    val items = Kind.entries.associateWith(::items).filterValues { it.isNotEmpty() }
    val all = if (items.isEmpty()) emptyList() else apps()
    for ((kind, names) in items) {
      val users = all.filter { it.code?.contains(kind.library) ?: true }
      val only = users.singleOrNull()
      for (item in names) {
        val to = only?.let(::listOf) ?: users.filter { !it.received && it.code != null && names(it.code, kind, item) }
        if (to.isEmpty()) continue
        gives.put(JSONObject().put("kind", kind.name).put("item", item).put("to", JSONArray(to.map { it.id })).put("move", only != null))
        to.forEach { asked.put(key(it.id, kind, item)) }
      }
    }
    return JSONObject().put("give", gives).put("apps", JSONArray(all.map { it.id })).put("asked", asked).put("done", false)
  }

  private fun items(kind: Kind): List<String> = when (kind) {
    Kind.DATABASE -> oldDatabases.walkTopDown().filter { it.isFile }.map { it.relativeTo(oldDatabases).path }
      .filter { f -> ENDS.none { it.isNotEmpty() && f.endsWith(it) } }.sorted().toList()
    Kind.SECRET -> oldSecrets()
  }

  private fun oldSecrets() = secrets.names().filter { name -> '/' !in name && HATCH.none(name.removePrefix("$SERVICE-")::startsWith) }.sorted()

  /** Does [code] have the name in quotes, or at the end of a longer text? */
  private fun names(code: String, kind: Kind, item: String): Boolean {
    if (kind == Kind.DATABASE) return quoted(code, item.substringAfterLast('/'))
    // Kept as "<service>-<name>", and long ago as "<name>".
    return quoted(code, item) || quoted(code, item.removePrefix("$SERVICE-")) ||
      item.indices.any { i -> item[i] == '-' && quoted(code, item.substring(0, i)) && quoted(code, item.substring(i + 1)) }
  }

  private fun quoted(code: String, name: String): Boolean {
    var i = if (name.isEmpty()) -1 else code.indexOf(name)
    while (i >= 0) {
      val before = code.getOrNull(i - 1)
      val after = code.getOrNull(i + name.length)
      if (before != null && before in "\"'`/" && after != null && after in "\"'`") return true
      i = code.indexOf(name, i + 1)
    }
    return false
  }

  // ---- files ----

  /** Nothing to give, or given before: done. What is there already is the app's own, and stays. */
  private fun give(from: File, to: File, move: Boolean) {
    if (!from.isFile || to.exists()) return
    to.parentFile!!.mkdirs()
    var ready = from
    if (!move) {
      ready = File(to.path + ".half")
      from.inputStream().use { i -> FileOutputStream(ready).use { o -> i.copyTo(o); o.fd.sync() } }
    }
    rename(ready, to)
    if (move) sync(from.parentFile!!)
  }

  private fun read(): JSONObject? = if (record.isFile) JSONObject(record.readText()) else null

  private fun write(json: JSONObject) {
    stores.mkdirs()
    val half = File(stores, "$RECORD.half")
    FileOutputStream(half).use { it.write(json.toString().toByteArray()); it.fd.sync() }
    rename(half, record)
  }

  private fun rename(from: File, to: File) {
    before()
    if (!from.renameTo(to)) throw IOException("could not put ${to.name} in place")
    sync(to.parentFile!!)
  }

  private fun sync(dir: File) {
    runCatching { FileChannel.open(dir.toPath(), StandardOpenOption.READ).use { it.force(true) } }
  }

  companion object {
    const val SQLITE = "SQLite"
    const val RECORD = ".moved.json"
    /** Hatch's own values in the secure store (app/src/onboarding/store.ts, bar/tts.ts). They stay as they are. */
    val HATCH = listOf("hatch.draft.", "hatch.name.", "hatch.onboard", "hatch.goal.", "hatch.asks.", "hatch.setup.", "hatch.tour.", "hatch.spokenReplies")
    private const val SERVICE = "key_v1"
    private const val PARKED = "old/"
    /** SQLite's files beside a database, then the database: once that is there, all of it is. */
    private val ENDS = listOf("-wal", "-shm", "-journal", "")

    /** The name in the one secure store of [app]'s secret [name]. App ids have no "/". */
    fun secret(app: String, name: String) = "app/$app/$name"

    private fun key(app: String, kind: Kind, item: String) = "$app ${kind.name} $item"
    private fun strings(a: JSONArray): List<String> = (0 until a.length()).map { a.getString(it) }
  }
}
