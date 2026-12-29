package dev.hatch.runtime

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CompletableDeferred

/** Backup and restore for Hatch's own screens (packages/kit/src/backup.tsx). Apps from other people get ERR_HATCH_NOT_ALLOWED. */
class HatchBackupModule : Module() {
  private val context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private var unsubscribe: (() -> Unit)? = null
  private var picking: CompletableDeferred<Uri?>? = null

  private fun hatchOnly() {
    if (Instances.isLocked(Instances.idOf(appContext.reactContext))) throw CodedException("ERR_HATCH_NOT_ALLOWED", "Apps from other people cannot do that", null)
  }

  /** The code of what went wrong, for the screen to say it (backup.tsx). */
  private suspend fun <T> plain(fn: suspend () -> T): T {
    hatchOnly()
    try {
      return fn()
    } catch (e: CodedException) {
      throw e
    } catch (e: Exception) {
      val code = (e as? Backup.BackupException)?.code ?: (e as? PlaceException)?.code ?: "ERROR"
      throw CodedException("ERR_BACKUP_$code", e.message, e)
    }
  }

  private suspend fun pick(intent: Intent): Uri? {
    val activity = appContext.currentActivity ?: Foreground.current() ?: throw CodedException("ERR_NO_ACTIVITY", "Hatch is not on screen", null)
    picking?.complete(null)
    val d = CompletableDeferred<Uri?>()
    picking = d
    activity.startActivityForResult(intent, REQUEST)
    return d.await()
  }

  private fun folder() = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
    // The top folder cannot be chosen: start in Documents, which can.
    .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Documents"))

  private fun file(n: Int, near: Uri?) = Intent(Intent.ACTION_CREATE_DOCUMENT)
    .addCategory(Intent.CATEGORY_OPENABLE)
    .setType("application/octet-stream")
    .putExtra(Intent.EXTRA_TITLE, "Hatch backup $n.hatchbackup")
    .apply { if (near != null) putExtra(DocumentsContract.EXTRA_INITIAL_URI, near) }

  override fun definition() = ModuleDefinition {
    Name("HatchBackup")
    Events("onChange")

    OnCreate {
      if (!Instances.isLocked(Instances.idOf(appContext.reactContext))) {
        unsubscribe = Backup.onChange { sendEvent("onChange", it) }
        appContext.reactContext?.applicationContext?.let { Backup.schedule(it) }
      }
    }
    OnDestroy {
      unsubscribe?.invoke()
      picking?.complete(null)
    }
    OnActivityResult { _, payload ->
      if (payload.requestCode == REQUEST) {
        picking?.complete(if (payload.resultCode == Activity.RESULT_OK) payload.data?.data else null)
        picking = null
      }
    }

    Function("status") { hatchOnly(); Backup.status(context) }
    Function("code") { hatchOnly(); Backup.code(context) }
    /** "folder" or "file" (two, one after the other). Resolves the recovery code, or null when the person went back. */
    AsyncFunction("choose") Coroutine { kind: String ->
      plain {
        val first = pick(if (kind == "folder") folder() else file(1, null)) ?: return@plain null
        val all = if (kind == "folder") listOf(first) else listOf(first, pick(file(2, first)) ?: return@plain null)
        Backup.choose(context, kind, all)
      }
    }
    Function("turnOn") { hatchOnly(); Backup.turnOn(context) }
    Function("turnOff") { hatchOnly(); Backup.turnOff(context) }
    Function("now") { hatchOnly(); Backup.now(context) }

    /** Resolves the phones whose backups are there, as JSON, or null when the person went back. */
    AsyncFunction("restorePick") Coroutine { kind: String ->
      plain {
        val uri = pick(if (kind == "folder") folder() else Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")) ?: return@plain null
        Backup.restorePicked(context, kind, uri)
      }
    }
    AsyncFunction("restoreLook") Coroutine { set: String, code: String -> plain { Backup.restoreLook(context, set, code) } }
    /** Hatch starts again when it worked. */
    AsyncFunction("restore") Coroutine { set: String, name: String, code: String -> plain { Backup.restore(context, set, name, code) } }
    AsyncFunction("restoreCancel") Coroutine { -> plain { Backup.restoreCancel(context) } }
    AsyncFunction("undoRestore") Coroutine { -> plain { Backup.undoRestore(context) } }
    /** One that waits for access or room: Hatch starts again and tries. */
    AsyncFunction("retryRestore") Coroutine { -> plain { Backup.retryRestore(context) } }
    AsyncFunction("copies") Coroutine { -> plain { Backup.copies(context) } }
    AsyncFunction("deleteCopies") Coroutine { known: List<String> -> plain { Backup.deleteCopies(context, known) } }
    AsyncFunction("forgetRestore") Coroutine { -> plain { Backup.forgetRestore(context) } }
  }

  companion object {
    private const val REQUEST = 7471
  }
}
