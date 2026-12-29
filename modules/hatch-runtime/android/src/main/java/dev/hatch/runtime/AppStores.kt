package dev.hatch.runtime

import android.Manifest
import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.net.Uri
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.system.Os
import android.util.Log
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebView
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.facebook.react.modules.network.ForwardingCookieHandler
import com.facebook.react.uimanager.ThemedReactContext
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.services.AppGuard
import expo.modules.kotlin.services.FilePermissionService
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/**
 * Each app's own secrets, databases, files, cache and web logins, and what it may reach of
 * anything else (design/PER_APP_STORES.md). Native libraries ask here, through AppGuard.
 *
 * An app from someone else has a React instance of its own, built on a [Box]: that says which
 * app asks, whatever its JavaScript claims, and gives libraries its own folders. The person's
 * own apps share an instance; loader.ts names the app and keeps their things in order there.
 */
object AppStores : AppGuard {
  private const val TAG = "HatchStores"
  private const val SECRETS = "SecureStore" // SecureStoreModule's file. Left out of backups by that name.

  private val OWN_DATABASE = Regex("${PrivateFiles.STORES}/([^/]+)/${StoreMove.SQLITE}/(.+)")

  private lateinit var app: Application
  private lateinit var rule: PrivateFiles
  private lateinit var addresses: Addresses
  private lateinit var move: StoreMove

  /** At process start, before any JavaScript, by whoever needs it first. */
  @Synchronized
  fun init(application: Application) {
    if (::app.isInitialized) return
    app = application
    rule = PrivateFiles(app.dataDir, app.filesDir, app.cacheDir, Environment.getExternalStorageDirectory())
    addresses = Addresses(rule, ::behind, ::foreign, app.packageName)
    move = StoreMove(app.filesDir, Secrets, ::everyApp)
    AppGuard.current = this
  }

  /** The one-time move of what apps kept together (StoreMove). What needs it earlier waits for it. */
  fun moveInBackground() {
    Thread({ runCatching { move.run() }.onFailure { Log.w(TAG, "old stores not moved yet", it) } }, "hatch-stores").apply { priority = Thread.MIN_PRIORITY }.start()
  }

  // ---- who asks ----

  /**
   * What the libraries of an app from someone else get for "the application": its own files
   * and cache folder. The real Application is one step further, for the few that need that.
   */
  class Box(private val application: Application) : ContextWrapper(application) {
    /** The app its instance belongs to; null while it is a spare. */
    @Volatile var id: String? = null

    override fun getFilesDir(): File = (id?.let { rule.filesOf(it) } ?: File(File(application.filesDir, PrivateFiles.STORES), ".none")).apply { mkdirs() }
    override fun getCacheDir(): File = (id?.let { rule.cacheOf(it) } ?: File(File(application.cacheDir, PrivateFiles.APPS), ".none")).apply { mkdirs() }

    /** What a ReactHost is made with: React Native takes its application context, which is the box. */
    val shell: Context = object : ContextWrapper(application) {
      override fun getApplicationContext(): Context = this@Box
    }
  }

  /** The app from someone else that asks, null for the person's own apps and Hatch. */
  private fun who(context: Context): PrivateFiles.Received? {
    var c: Context? = context
    while (c != null) {
      when (c) {
        is Box -> return received(c.id)
        is ThemedReactContext -> c = c.reactApplicationContext
        is MiniAppActivity -> return c.receivedId?.let(::received)
        is ContextWrapper -> c = c.baseContext
        else -> return null
      }
    }
    return null
  }

  private fun received(id: String?) = PrivateFiles.Received(id, { other -> id != null && HatchDataModule.mayUse(app, Instances.RECEIVED_PREFIX + id, id, other) }) { id != null && allowed(id, Grants.FILES) }
  private fun allowed(id: String, capability: String) = Grants.isGranted(Instances.RECEIVED_PREFIX + id, capability)

  // ---- files ----

  override fun refuses(context: Context, path: String, permission: FilePermissionService.Permission): Boolean =
    rule.refuses(path, permission == FilePermissionService.Permission.WRITE, who(context))

  override fun refusesAddress(context: Context, address: String, named: Boolean): Boolean = addresses.refuses(address, who(context), named)

  /** The file one of Hatch's own content addresses opens: null when it is none (a picture in memory), "" when it does not open. */
  private fun behind(address: String): String? = try {
    app.contentResolver.openFileDescriptor(Uri.parse(address), "r").use { fd ->
      if (fd == null) "" else Os.readlink("/proc/self/fd/${fd.fd}").takeIf { it.startsWith("/") }
    }
  } catch (_: Exception) {
    ""
  }

  /** Another app's content (a photo, a contact): what the person picked for this app, or allowed it. */
  private fun foreign(address: String, by: PrivateFiles.Received): Boolean {
    val id = by.id ?: return false
    val authority = Uri.parse(address).authority.orEmpty()
    if (authority == "com.android.contacts") return allowed(id, Grants.CONTACTS)
    if (by.files) return true
    val picked = File(app.filesDir, "hatch/photos/$id.json")
    return picked.isFile && runCatching { JSONArray(picked.readText()).let { a -> (0 until a.length()).any { a.optString(it).let { p -> p == address || Addresses.decode(p) == address } } } }.getOrDefault(false)
  }

  // ---- secrets and databases ----

  override fun secretPrefix(context: Context, app: String?, names: List<String>): String {
    val by = who(context)
    if (by != null) {
      moved()
      return StoreMove.secret(by.id ?: throw refused("Secrets"), "")
    }
    // Hatch's own values are under no app (StoreMove.HATCH).
    if (app == null) return ""
    if (!HatchPaths.isValidId(app)) throw refused("Secrets")
    asIo { move.askSecret(app, names) }
    return StoreMove.secret(app, "")
  }

  /**
   * An app's databases are asked for as "stores/<app>/SQLite/<name>" (app/src/runtime/ownStores.ts):
   * no path of a file, since to everything else an own app's are closed. Any other path follows the file rule.
   */
  override fun database(context: Context, path: String): String {
    moved()
    val by = who(context)
    val own = OWN_DATABASE.matchEntire(path)
    if (own != null) {
      val (id, name) = own.destructured
      val folder = move.databases(id).canonicalFile
      val file = File(folder, name).canonicalFile
      if (!HatchPaths.isValidId(id) || (by != null && by.id != id) || !file.path.startsWith("${folder.path}/")) throw IOException("This app may not use the database $path")
      if (by == null) asIo { move.askDatabase(id, File(move.databases(id), file.path.removePrefix("${folder.path}/"))) }
      return file.path
    }
    val file = File(path).canonicalFile
    if (rule.refuses(file.path, true, by)) throw IOException("This app may not use the database $path")
    return file.path
  }

  private fun moved() = asIo { move.run() }

  private fun asIo(work: () -> Unit) = try {
    work()
  } catch (e: Exception) {
    Log.w(TAG, "stores not ready", e)
    throw CodedException("ERR_HATCH_STORES", "Hatch could not get this app's data ready: ${e.message}. Free some space and open the app again.", e)
  }

  private fun refused(what: String) = CodedException("ERR_HATCH_NOT_ALLOWED", "$what are not available here", null)

  private object Secrets : StoreMove.Secrets {
    private val prefs get() = app.getSharedPreferences(SECRETS, Context.MODE_PRIVATE)
    override fun names(): Set<String> = prefs.all.keys.toSet()
    override fun has(name: String) = prefs.contains(name)
    override fun change(copy: List<Pair<String, String>>, remove: List<String>) {
      val edit = prefs.edit()
      copy.forEach { (from, to) -> prefs.getString(from, null)?.let { edit.putString(to, it) } }
      remove.forEach(edit::remove)
      if (!edit.commit()) throw IOException("could not write the secure store")
    }
  }

  /** Every app that is or was on this phone (ReceivedApps keeps both records for good), with its code while it is there. */
  private fun everyApp(): List<StoreMove.App> {
    val here = HatchPaths.apps.list() ?: throw IOException("Hatch's folder cannot be read yet")
    return (here.toList() + ReceivedApps.known(app)).distinct().filter(HatchPaths::isValidId).map { id ->
      StoreMove.App(id, ReceivedApps.isReceived(app, id), HatchPaths.bundle(id).let { if (it.isFile) it.readText() else null })
    }
  }

  /**
   * After a restore was put in place or taken back: signs out [again] and, when [all], every app
   * from someone else that is on this phone or was before. Each by itself: the ones that failed.
   */
  fun signOut(context: Context, again: Set<String>, all: Boolean): Set<String> {
    init(context.applicationContext as Application)
    val ids = again.toMutableSet()
    if (all) {
      // What was there before is in a folder per restore (packages/bare/src/backup/restore.js).
      for (root in listOf(app.filesDir) + File(app.filesDir, "hatch/before-restore").listFiles().orEmpty()) {
        val o = runCatching { JSONObject(File(root, "hatch/received.json").readText()) }.getOrNull() ?: continue
        ids += o.keys().asSequence().filter { o.optJSONObject(it)?.optBoolean("local") != true }
      }
    }
    return ids.filterTo(HashSet()) { id ->
      val secrets = runCatching { Secrets.change(emptyList(), Secrets.names().filter { it.startsWith(StoreMove.secret(id, "")) }) }
      val web = runCatching { if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) ProfileStore.getInstance().deleteProfile("app-$id") }
      for (e in listOfNotNull(secrets.exceptionOrNull(), web.exceptionOrNull())) Log.e(TAG, "could not sign out $id", e)
      secrets.isFailure || web.isFailure
    }
  }

  /** Before a backup reads the stores: not in the middle of the move. */
  fun settle() = move.run()

  /** Is there anything on this phone that belongs to an app with this id? A new app must not find it. */
  fun holds(context: Context, id: String): Boolean =
    id in ReceivedApps.known(context) || rule.filesOf(id).exists() || Secrets.names().any { it.startsWith(StoreMove.secret(id, "")) } ||
      answers(context, id).any { it.exists() }

  /** What the person let an app use, where Hatch keeps it. */
  private fun answers(context: Context, id: String) = listOf("grants/$id.json", "photos/$id.json", "data/$id.json").map { File(context.filesDir, "hatch/$it") }

  /**
   * Everything the closed app from someone else [id] kept on this phone goes, for good: files, databases,
   * cache, secrets, web logins and what it was allowed. Throws when some of it could not go yet (Android
   * keeps web logins a page has used until Hatch starts again): asking again takes the rest. Not on the main thread.
   */
  fun forget(context: Context, id: String) {
    require(HatchPaths.isValidId(id) && ReceivedApps.isReceived(context, id)) { "$id is not an app from someone else" }
    move.forget(id)
    val gone = rule.forget(id)
    Grants.revoke(context, id, null)
    DataStore.revoke(context, id, null)
    answers(context, id).forEach { it.delete() }
    if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
      val web = CompletableFuture<Unit>()
      Handler(Looper.getMainLooper()).post {
        runCatching { ProfileStore.getInstance().deleteProfile("app-$id") }.fold({ web.complete(Unit) }, { web.completeExceptionally(it) })
      }
      web.get(10, TimeUnit.SECONDS)
    }
    if (!gone) throw IOException("some files of $id are still there")
  }

  /**
   * The person took [id] as their own: its files go to the folder own apps share, where the name
   * is free (the rest stays put). Its secrets and databases are already where an own app's are.
   */
  fun unlocked(id: String) {
    val mine = rule.filesOf(id).listFiles().orEmpty().filter { it.name != StoreMove.SQLITE && it.name !in PrivateFiles.IN_FILES }
    for (f in mine) File(app.filesDir, f.name).let { if (!it.exists()) f.renameTo(it) }
  }

  // ---- web pages and cookies ----

  override fun webProfile(context: Context): String? = who(context)?.let { "app-${it.id ?: return ""}" }

  override fun closePage(page: WebView) {
    val profile = webProfile(page.context) ?: return
    page.settings.allowFileAccess = false
    page.settings.allowContentAccess = false
    if (profile.isNotEmpty() && WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) WebViewCompat.setProfile(page, profile)
    else page.settings.blockNetworkLoads = true // this web view cannot keep logins apart, so nothing from the web
  }

  override fun ownCookies(context: Context, handler: ForwardingCookieHandler) {
    if (who(context) == null) return
    val field = ForwardingCookieHandler::class.java.getDeclaredField("cookieManager").apply { isAccessible = true }
    field.set(handler, Cookies { webProfile(context).orEmpty() })
  }

  override fun refusesUse(context: Context, permission: String): Boolean {
    val by = who(context) ?: return false
    val capability = when (permission) {
      Manifest.permission.CAMERA -> Grants.CAMERA
      Manifest.permission.RECORD_AUDIO -> Grants.MIC
      Manifest.permission.ACCESS_FINE_LOCATION -> Grants.LOCATION
      else -> return false
    }
    return by.id == null || !allowed(by.id, capability)
  }

  /**
   * The cookies of an app's web pages, for its requests too. Found at the first request: that
   * needs Android's web view, which costs an app start nothing this way. A phone whose web
   * view cannot keep them apart has none.
   */
  private class Cookies(private val profile: () -> String) : CookieManager() {
    private val own: CookieManager? by lazy {
      val found = CompletableFuture<CookieManager?>()
      val find = Runnable {
        found.complete(runCatching {
          val name = profile()
          if (name.isEmpty() || !WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) null else ProfileStore.getInstance().getOrCreateProfile(name).cookieManager
        }.getOrNull())
      }
      if (Looper.myLooper() == Looper.getMainLooper()) find.run() else Handler(Looper.getMainLooper()).post(find)
      runCatching { found.get(5, TimeUnit.SECONDS) }.getOrNull()
    }

    override fun getCookie(url: String?): String? = own?.getCookie(url)
    override fun setCookie(url: String?, value: String?) = own?.setCookie(url, value) ?: Unit
    override fun setCookie(url: String?, value: String?, callback: ValueCallback<Boolean>?) = own?.setCookie(url, value, callback) ?: callback?.onReceiveValue(false) ?: Unit
    override fun removeAllCookies(callback: ValueCallback<Boolean>?) = own?.removeAllCookies(callback) ?: callback?.onReceiveValue(false) ?: Unit
    override fun removeSessionCookies(callback: ValueCallback<Boolean>?) = own?.removeSessionCookies(callback) ?: callback?.onReceiveValue(false) ?: Unit
    override fun hasCookies(): Boolean = own?.hasCookies() ?: false
    override fun flush() = own?.flush() ?: Unit
    override fun acceptCookie(): Boolean = own != null
    override fun setAcceptCookie(accept: Boolean) {}
    override fun acceptThirdPartyCookies(view: WebView?): Boolean = false
    override fun setAcceptThirdPartyCookies(view: WebView?, accept: Boolean) {}
    @Deprecated("Deprecated in Java") override fun removeSessionCookie() {}
    @Deprecated("Deprecated in Java") override fun removeAllCookie() {}
    @Deprecated("Deprecated in Java") override fun removeExpiredCookie() {}
  }
}
