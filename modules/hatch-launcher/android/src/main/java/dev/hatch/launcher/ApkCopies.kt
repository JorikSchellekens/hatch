package dev.hatch.launcher

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import android.os.UserManager
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Log
import com.android.apksig.ApkSigner
import com.android.apksig.KeyConfig
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.cert.X509Certificate
import java.util.UUID
import org.json.JSONArray

/**
 * App copies: an installed app decoded on the phone, changed by Claude, rebuilt,
 * signed with a key only this phone has, and installed as a separate package
 * that stands in for the original (CopyCatalog).
 *
 * Storage, all in noBackupFilesDir (never backed up, never under cacheDir, so
 * no FileProvider can hand a copy out):
 *   app-copies/<original>/copy-id        the copy's package, dev.hatch.copy.c<32 hex>
 *                        /tree/          the decoded project, the one full copy
 *                        /rev            which edit the tree is at
 *                        /source         the original's lastUpdateTime when decoded
 *                        /requests.json  what the person asked for, to redo after an update
 *                        /copy.apk       the last build, until Android installed it
 *                        /current.apk    the version installed now (kept for Undo's sake)
 *                        /previous.apk   the version before the last change: Undo reinstalls it
 *                        /undo/          the files the last change replaced (old/, created,
 *                                        rev): Undo puts them back in tree/
 *                        /undoing        the build in copy.apk is an Undo
 *                        /inactive       the person went back to the original
 *                        /installed      the copy has been installed at least once
 *                        /journal/       undo for a build in progress
 *   app-copy-work/<job>/                 one edit: original, base, request, overlay/
 * An edit never copies the tree: Claude's tools write only to the job's overlay
 * (hatchd apkCopyTools.mjs) and a build applies the overlay to the tree with a
 * journal, so a failed build or a killed process puts the tree back.
 *
 * Everything that writes runs in the :apkcopy process (ApkCopyService), one
 * step at a time. The launcher process only reads ([catalog], [assistTarget]).
 */
internal object ApkCopies {
  private const val TAG = "HatchAppCopies"
  private const val KEY_ALIAS = "hatch-app-copies"
  private const val DAY_MS = 24L * 60 * 60 * 1000
  val packageName = Regex("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+")
  val copyName = Regex("dev\\.hatch\\.copy\\.c[0-9a-f]{32}")
  private val jobName = Regex("[0-9a-f]{32}")

  fun projects(context: Context) = File(context.noBackupFilesDir, "app-copies")
  private fun work(context: Context) = File(context.noBackupFilesDir, "app-copy-work")

  // ---- reading (any process) -----------------------------------------------

  data class Record(val original: String, val copyId: String, val dir: File)

  fun records(context: Context): List<Record> =
    projects(context).listFiles()?.filter { it.isDirectory && packageName.matches(it.name) && !copyName.matches(it.name) }
      ?.mapNotNull { dir ->
        val id = File(dir, "copy-id").takeIf { it.isFile }?.readText() ?: return@mapNotNull null
        if (copyName.matches(id)) Record(dir.name, id, dir) else null
      }.orEmpty()

  @Volatile private var cached: Map<String, CopyCatalog.Copy>? = null

  /** Copy package to what it stands in for. Cached until [invalidate] (apps changed, or a copy step ran). */
  fun catalog(context: Context): Map<String, CopyCatalog.Copy> {
    cached?.let { return it }
    val pm = context.packageManager
    val fresh = records(context).associate { r ->
      val source = File(r.dir, "source").takeIf { it.isFile }?.readText()?.toLongOrNull()
      val now = runCatching { pm.getPackageInfo(r.original, 0).lastUpdateTime }.getOrNull()
      r.copyId to CopyCatalog.Copy(
        original = r.original,
        active = !File(r.dir, "inactive").exists(),
        originalUpdated = source != null && now != null && now != source,
      )
    }
    cached = fresh
    return fresh
  }

  fun invalidate() {
    cached = null
  }

  fun originalOf(context: Context, copy: String): String? = catalog(context)[copy]?.original

  /** The original to edit for an assistant request or an Ask Hatch tap from [pkg] (an original or its copy). */
  fun assistTarget(context: Context, pkg: String, uid: Int): Map<String, Any?>? {
    if (!packageName.matches(pkg) || pkg == context.packageName) return null
    val pm = context.packageManager
    val app = pm.getApplicationInfo(pkg, 0)
    if ((uid >= 0 && uid != app.uid) ||
      app.flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0) return null
    val original = if (copyName.matches(pkg)) originalOf(context, pkg) ?: return null else pkg
    val label = runCatching { pm.getApplicationLabel(pm.getApplicationInfo(original, 0)) }.getOrNull()
      ?: pm.getApplicationLabel(app)
    return mapOf("pkg" to original, "name" to label.toString())
  }

  // ---- writing (the :apkcopy process only) ---------------------------------

  private fun project(context: Context, original: String): File {
    require(packageName.matches(original) && original != context.packageName && !copyName.matches(original)) {
      "Choose an original Android app to copy."
    }
    return File(projects(context), original)
  }

  private fun job(context: Context, id: String): File {
    require(jobName.matches(id)) { "This edit couldn't be opened." }
    return File(work(context), id)
  }

  private fun tree(project: File) = File(project, "tree")

  private fun rev(project: File): String = File(project, "rev").readText().also {
    check(it == "base" || jobName.matches(it)) { "This app copy couldn't be opened." }
  }

  private fun copyId(project: File): String {
    val file = File(project, "copy-id")
    check(file.isFile) { "Open the app for editing first." }
    return file.readText().also { check(copyName.matches(it)) { "This app copy couldn't be opened." } }
  }

  /**
   * Why Hatch won't change this app, or null when it may (CopyGuard and the
   * Android limits below). Read-only, so the launcher can ask when the menu
   * opens, before anyone types; cached per package and version. Uses only
   * [context], never the Launcher singleton: this also runs in the :apkcopy
   * process, where Launcher is never set up (ApkCopyProcessTest).
   */
  fun refusal(context: Context, original: String): String? {
    if (CopyGuard.isMoneyApp(original)) return CopyGuard.MONEY
    val pm = context.packageManager
    val info = try {
      pm.getPackageInfo(original, PackageManager.GET_PERMISSIONS)
    } catch (e: PackageManager.NameNotFoundException) {
      return "This app isn't installed."
    }
    val key = "$original@${info.lastUpdateTime}"
    refusals[key]?.let { return it.ifEmpty { null } }
    val app = info.applicationInfo ?: return "This app isn't installed."
    @Suppress("DEPRECATION") val shared = info.sharedUserId
    val why = when {
      app.flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0 -> "Android system apps can't be copied."
      shared != null -> "Apps that share an Android user ID can't be copied."
      else -> CopyGuard.refusal(original, info.requestedPermissions?.toList().orEmpty(), apks(app))
    }
    refusals[key] = why.orEmpty()
    return why
  }

  private val refusals = java.util.concurrent.ConcurrentHashMap<String, String>()

  private fun apks(app: ApplicationInfo) = listOf(File(app.sourceDir)) + app.splitSourceDirs.orEmpty().map(::File)

  /** This Android profile's serial, from [context] (not Launcher: see [refusal]). */
  private fun mySerial(context: Context): Long =
    context.getSystemService(UserManager::class.java).getSerialNumberForUser(Process.myUserHandle())

  /** Decodes the original into tree/, once, refusing apps Hatch won't copy (CopyGuard). */
  private fun prepare(context: Context, original: String, serial: Double?): File {
    require(serial == null || serial == mySerial(context).toDouble()) {
      "Apps in another Android profile can't be copied."
    }
    // Every guardrail first, before any work (owner, 2026-12-11: Revolut showed a generic failure).
    refusal(context, original)?.let { throw IllegalArgumentException(it) }
    val project = project(context, original)
    Journal(project).rollback()
    if (tree(project).isDirectory && File(project, "rev").isFile) return project
    val pm = context.packageManager
    val info = pm.getPackageInfo(original, PackageManager.GET_PERMISSIONS)
    val app = requireNotNull(info.applicationInfo) { "This app isn't installed." }
    val apks = apks(app)

    project.mkdirs()
    val idFile = File(project, "copy-id")
    val copyId = if (idFile.isFile) copyId(project) else "dev.hatch.copy.c" + UUID.randomUUID().toString().replace("-", "")
    val staged = Files.createTempDirectory(project.toPath(), ".preparing-").toFile()
    try {
      val apk = snapshotApk(staged, apks)
      check(pm.getPackageInfo(original, 0).lastUpdateTime == info.lastUpdateTime) {
        "The app updated while Hatch was copying it. Try again."
      }
      val source = File(staged, "tree")
      ApkCopyProject.decode(apk, source)
      ApkCopyProject.setCopyIdentity(source, original, copyId)
      apk.delete()
      tree(project).deleteRecursively()
      move(source, tree(project))
      if (!idFile.isFile) write(idFile, copyId)
      write(File(project, "source"), info.lastUpdateTime.toString())
      write(File(project, "rev"), "base")
      invalidate()
      return project
    } finally {
      staged.deleteRecursively()
    }
  }

  @Synchronized
  fun begin(context: Context, original: String, serial: Double?, request: String): String {
    prune(context)
    val project = prepare(context, original, serial)
    val id = UUID.randomUUID().toString().replace("-", "")
    val job = job(context, id)
    check(job.mkdirs()) { "Couldn't make room for the change." }
    try {
      File(job, "original").writeText(original)
      File(job, "base").writeText(rev(project))
      File(job, "request").writeText(request.take(4000))
      return id
    } catch (error: Exception) {
      job.deleteRecursively()
      throw error
    }
  }

  @Synchronized
  fun discard(context: Context, id: String) {
    job(context, id).deleteRecursively()
  }

  /**
   * Builds the edit. When it changes the manifest in a way the person should
   * see (ManifestDiff), returns the list and its fingerprint without building;
   * the build goes ahead only when [accept] is that fingerprint.
   */
  @Synchronized
  fun build(context: Context, id: String, accept: String?): Map<String, Any?> {
    val job = job(context, id)
    val original = File(job, "original").readText()
    val project = project(context, original)
    val journal = Journal(project)
    journal.rollback()
    val copyId = copyId(project)
    val tree = tree(project)
    check(File(job, "base").readText() == rev(project)) { "A newer change is already ready. Ask again to build on it." }
    check(File(job, "changed").isFile) { "No changes were made to the app." }
    val overlay = File(job, "overlay")

    val edited = File(overlay, "AndroidManifest.xml")
    if (edited.isFile) {
      val after = edited.readText()
      val manifest = ManifestDiff.parse(after).documentElement
      check(manifest.getAttribute("package") == copyId) { "Set the package in AndroidManifest.xml back to $copyId." }
      check(CopyGuard.LICENSE_PERMISSION !in ManifestDiff.permissions(manifest)) { CopyGuard.CHECKS_COPIES }
      val changes = ManifestDiff.changes(File(tree, "AndroidManifest.xml").readText(), after)
      val fingerprint = ManifestDiff.fingerprint(changes)
      if (changes.isNotEmpty() && accept != fingerprint) return mapOf("changes" to changes, "fingerprint" to fingerprint)
    }

    val staged = Files.createTempDirectory(project.toPath(), ".building-").toFile()
    try {
      journal.begin()
      val root = overlay.canonicalFile
      overlay.walkTopDown().filter { it.isFile }.forEach { file ->
        check(!Files.isSymbolicLink(file.toPath()) && file.canonicalPath.startsWith(root.path + File.separator)) {
          "This edit has a file Hatch can't use."
        }
        journal.replace(file.relativeTo(overlay).path, file)
      }
      // Ask Hatch, put back at every build (ApkCopyHook).
      journal.backup("AndroidManifest.xml")
      val manifest = File(tree, "AndroidManifest.xml")
      manifest.writeText(ApkCopyHook.inject(manifest.readText(), copyId))
      ApkCopyHook.installSmali(tree, hookFiles(context))
      // Names only one app on the phone may have (provider authorities, permissions, account
      // types) are the copy's own, also after Claude's edit; then checked before Android sees it.
      CopyIdentity.apply(tree, original, copyId, false) { file -> journal.backup(file.relativeTo(tree).path) }
      clash(context, tree, original, copyId)?.let { throw IllegalStateException(it) }

      val raw = File(staged, "unsigned.apk")
      val signed = File(staged, "signed.apk")
      ApkCopyProject.build(tree, raw, copyId)
      ApkSigner.Builder(listOf(signer(copyId)))
        .setInputApk(raw)
        .setOutputApk(signed)
        .setMinSdkVersion(29)
        .setV1SigningEnabled(false)
        .setV2SigningEnabled(true)
        .setV3SigningEnabled(false)
        .build()
        .sign()
      check(context.packageManager.getPackageArchiveInfo(signed.path, 0)?.packageName == copyId) {
        "Android couldn't read the built copy."
      }
      move(signed, File(project, "copy.apk"))
      write(File(project, "rev"), id)
      val request = File(job, "request").takeIf { it.isFile }?.readText().orEmpty()
      if (request.isNotBlank()) write(File(project, "requests.json"), JSONArray(requests(project) + request).toString())
      File(project, "inactive").delete()
      File(project, "undoing").delete()
      // What this change replaced stays, so Undo can put it back (one change deep).
      journal.keep(File(project, "undo"), File(job, "base").readText())
      job.deleteRecursively()
      invalidate()
      return mapOf("ready" to true)
    } catch (error: Throwable) {
      journal.rollback()
      throw error
    } finally {
      staged.deleteRecursively()
    }
  }

  /**
   * The pre-install check: names in the copy that Android gives to one app only and that
   * the original (or another app) already has. Null when the copy can go in next to them.
   */
  private fun clash(context: Context, tree: File, original: String, copyId: String): String? {
    val names = CopyIdentity.declared(tree)
    val taken = LinkedHashSet(CopyIdentity.stillOriginal(names, original))
    val pm = context.packageManager
    fun other(owner: String?) = owner != null && owner != copyId
    for (a in names.authorities) if (other(runCatching { pm.resolveContentProvider(a, 0)?.packageName }.getOrNull())) taken += a
    for (p in names.permissions) if (other(runCatching { pm.getPermissionInfo(p, 0).packageName }.getOrNull())) taken += p
    for (g in names.permissionGroups) if (other(runCatching { pm.getPermissionGroupInfo(g, 0).packageName }.getOrNull())) taken += g
    val accounts = runCatching { android.accounts.AccountManager.get(context).authenticatorTypes.toList() }.getOrDefault(emptyList())
    for (t in names.accountTypes) if (accounts.any { it.type == t && other(it.packageName) }) taken += t
    if (taken.isEmpty()) return null
    Log.w(TAG, "copy of $original clashes on: $taken")
    return "The copy still uses names Android lets only one app have: ${taken.joinToString(", ")}. Give each a name that starts with $copyId."
  }

  /** Hands the last build to Android's installer. The answer goes to ApkCopyInstallReceiver. */
  @Synchronized
  fun install(context: Context, original: String, label: String, request: String? = null, commit: String? = null) {
    val project = project(context, original)
    val copyId = copyId(project)
    val apk = File(project, "copy.apk")
    check(apk.isFile) { "Build your copy first." }
    val update = runCatching { context.packageManager.getPackageInfo(copyId, 0) }.isSuccess
    val installer = context.packageManager.packageInstaller
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
      setAppPackageName(copyId)
      setSize(apk.length())
      setInstallReason(PackageManager.INSTALL_REASON_USER)
      // Not LOCAL_FILE: Android 13+ would put "restricted settings" on the copy.
      if (Build.VERSION.SDK_INT >= 33) setPackageSource(PackageInstaller.PACKAGE_SOURCE_OTHER)
      // Every change after the first: Hatch installed the copy, so Android may update it without
      // asking again (UPDATE_PACKAGES_WITHOUT_USER_ACTION; Android 12+). Android still asks when
      // its conditions are not met (the copy's target SDK, among others): needs the phone to verify.
      if (update && Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    }
    val sessionId = installer.createSession(params)
    val session = installer.openSession(sessionId)
    try {
      session.openWrite("copy.apk", 0, apk.length()).use { out ->
        apk.inputStream().use { it.copyTo(out, 1 shl 16) }
        session.fsync(out)
      }
      val answer = Intent(context, ApkCopyInstallReceiver::class.java)
        .setPackage(context.packageName)
        .putExtra(ApkCopyInstallReceiver.EXTRA_ORIGINAL, original)
        .putExtra(ApkCopyInstallReceiver.EXTRA_LABEL, label)
        .putExtra(ApkCopyInstallReceiver.EXTRA_COPY, copyId)
        .putExtra(ApkCopyInstallReceiver.EXTRA_FIRST, !update)
        .apply {
          if (request != null) putExtra(ApkCopyInstallReceiver.EXTRA_REQUEST, request)
          if (commit != null) putExtra(ApkCopyInstallReceiver.EXTRA_COMMIT, commit)
        }
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
      session.commit(PendingIntent.getBroadcast(context, sessionId, answer, flags).intentSender)
      session.close()
    } catch (error: Exception) {
      runCatching { session.abandon() }
      throw error
    }
  }

  /** Android installed the copy: the build is no longer needed. */
  @Synchronized
  fun installed(context: Context, original: String) {
    val project = project(context, original)
    val built = File(project, "copy.apk")
    val current = File(project, "current.apk")
    val previous = File(project, "previous.apk")
    if (built.isFile) {
      if (File(project, "undoing").exists()) {
        // Undo installed the version before: it is current again, and there is nothing further back.
        previous.delete()
        File(project, "undoing").delete()
      } else if (current.isFile) {
        move(current, previous)
      }
      move(built, current)
    }
    if (File(project, "copy-id").isFile) File(project, "installed").createNewFile()
    invalidate()
  }

  /**
   * Undo of the last change: its files go back into tree/ and the version
   * before it is staged as copy.apk for [install]. Returns false when there is
   * nothing to go back to but the original (the first change): the caller
   * offers "Back to the original" instead.
   */
  @Synchronized
  fun undo(context: Context, original: String): Boolean {
    val project = project(context, original)
    copyId(project)
    val undo = File(project, "undo")
    val previous = File(project, "previous.apk")
    if (!undo.isDirectory || !previous.isFile) return false
    Journal(project).rollback()
    val before = File(undo, "rev").takeIf { it.isFile }?.readText()
    Journal(project, "undo").rollback()
    if (before != null) write(File(project, "rev"), before)
    val asked = requests(project)
    if (asked.isNotEmpty()) write(File(project, "requests.json"), JSONArray(asked.dropLast(1)).toString())
    previous.copyTo(File(project, "copy.apk"), overwrite = true)
    File(project, "undoing").createNewFile()
    invalidate()
    return true
  }

  /**
   * "Back to the original": the copy stops standing in for the original and the
   * decoded project and builds are deleted. The small record stays until the
   * copy is uninstalled, so a copy the person keeps installed stays out of the
   * drawer. Returns the copy's package, for Android's uninstall prompt.
   */
  @Synchronized
  fun revert(context: Context, original: String): String {
    val project = project(context, original)
    val copyId = copyId(project)
    write(File(project, "inactive"), System.currentTimeMillis().toString())
    dropBuilds(context, project, original)
    invalidate()
    return copyId
  }

  /**
   * The original was updated: start the copy again from the new version, with
   * the same package and key. Returns what the person asked for before, for
   * Claude to make again.
   */
  @Synchronized
  fun redo(context: Context, original: String): List<String> {
    val project = project(context, original)
    copyId(project)
    val asked = requests(project)
    dropBuilds(context, project, original)
    File(project, "requests.json").delete()
    invalidate()
    return asked
  }

  /** The copy was uninstalled: forget it entirely. */
  @Synchronized
  fun forget(context: Context, copy: String) {
    for (r in records(context)) if (r.copyId == copy) delete(context, r)
    invalidate()
  }

  /**
   * Keeps storage bounded: edits left behind for a day, copies uninstalled while
   * Hatch was not running, and projects never installed for a week.
   */
  @Synchronized
  fun prune(context: Context) {
    val now = System.currentTimeMillis()
    work(context).listFiles()?.forEach { if (now - it.lastModified() > DAY_MS) it.deleteRecursively() }
    val pm = context.packageManager
    for (r in records(context)) {
      Journal(r.dir).rollback()
      val installed = runCatching { pm.getPackageInfo(r.copyId, 0) }.isSuccess
      val marker = File(r.dir, "installed")
      val touched = maxOf(File(r.dir, "copy-id").lastModified(), File(r.dir, "rev").lastModified())
      when {
        installed -> if (!marker.exists()) marker.createNewFile()
        marker.exists() -> delete(context, r)
        now - touched > 7 * DAY_MS -> delete(context, r)
      }
    }
    invalidate()
  }

  private fun delete(context: Context, r: Record) {
    dropBuilds(context, r.dir, r.original)
    r.dir.deleteRecursively()
    runCatching {
      KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry("$KEY_ALIAS:${r.copyId}")
    }.onFailure { Log.w(TAG, "couldn't delete the key for ${r.copyId}", it) }
  }

  private fun dropBuilds(context: Context, project: File, original: String) {
    Journal(project).rollback()
    tree(project).deleteRecursively()
    File(project, "copy.apk").delete()
    File(project, "current.apk").delete()
    File(project, "previous.apk").delete()
    File(project, "undoing").delete()
    File(project, "undo").deleteRecursively()
    File(project, "rev").delete()
    File(project, "source").delete()
    project.listFiles()?.filter { it.name.startsWith(".") }?.forEach { it.deleteRecursively() }
    work(context).listFiles()?.forEach { job ->
      if (runCatching { File(job, "original").readText() }.getOrNull() == original) job.deleteRecursively()
    }
  }

  private fun requests(project: File): List<String> = runCatching {
    val array = JSONArray(File(project, "requests.json").readText())
    (0 until array.length()).map { array.getString(it) }
  }.getOrDefault(emptyList())

  private fun hookFiles(context: Context): Map<String, ByteArray> {
    val names = context.assets.list("copyhook").orEmpty().filter { it.endsWith(".smali") }
    check(names.isNotEmpty()) { "This Hatch build is missing its Ask Hatch tab." }
    return names.associateWith { name -> context.assets.open("copyhook/$name").use { it.readBytes() } }
  }

  private fun snapshotApk(staged: File, apks: List<File>): File {
    apks.forEach(ApkCopyProject::checkArchive)
    if (apks.size == 1) return apks[0].copyTo(File(staged, "input.apk"))
    val parts = File(staged, "parts").apply { mkdir() }
    apks.forEachIndexed { index, apk -> apk.copyTo(File(parts, if (index == 0) "base.apk" else "split-$index.apk")) }
    val merged = File(staged, "input.apk")
    ApkCopyProject.merge(parts, merged)
    parts.deleteRecursively()
    return merged
  }

  private fun write(target: File, text: String) {
    val temp = File.createTempFile(".edit-", null, requireNotNull(target.parentFile))
    try {
      temp.writeText(text)
      move(temp, target)
    } finally {
      temp.delete()
    }
  }

  private fun move(from: File, to: File) {
    Files.move(from.toPath(), to.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
  }

  private fun signer(copyId: String): ApkSigner.SignerConfig {
    val alias = "$KEY_ALIAS:$copyId"
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    if (!store.containsAlias(alias)) {
      KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore").apply {
        initialize(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
          .setKeySize(2048)
          .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA512)
          .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1, KeyProperties.SIGNATURE_PADDING_RSA_PSS)
          .build())
      }.generateKeyPair()
    }
    val key = store.getKey(alias, null) as PrivateKey
    val cert = store.getCertificate(alias) as X509Certificate
    return ApkSigner.SignerConfig.Builder("Hatch Copy", KeyConfig.Jca(key), listOf(cert)).build()
  }
}

/**
 * Undo for one build: files the build replaced are saved under journal/old,
 * files it added are listed in journal/created. [rollback] is safe to run again
 * after a crash part way, and runs before anything else touches the project.
 * Pure JVM code: unit tested in JournalTest.
 */
internal class Journal(project: File, name: String = "journal") {
  private val dir = File(project, name)
  private val old = File(dir, "old")
  private val created = File(dir, "created")
  private val tree = File(project, "tree")
  private val added = HashSet<String>()

  fun begin() {
    dir.deleteRecursively()
    check(old.mkdirs()) { "Couldn't make room for the change." }
    created.writeText("")
    added.clear()
  }

  /** Saves tree/[rel] before the build changes it (once per build). */
  fun backup(rel: String) {
    val target = File(tree, rel)
    val saved = File(old, rel)
    if (saved.exists() || rel in added) return
    if (target.isFile) {
      saved.parentFile?.mkdirs()
      target.copyTo(saved)
    } else {
      added += rel
      created.appendText(rel + "\n")
    }
  }

  fun replace(rel: String, from: File) {
    backup(rel)
    val target = File(tree, rel)
    target.parentFile?.mkdirs()
    from.copyTo(target, overwrite = true)
  }

  fun rollback() {
    if (!dir.exists()) return
    if (created.isFile) created.readLines().filter { it.isNotEmpty() }.forEach { File(tree, it).delete() }
    if (old.isDirectory) old.walkTopDown().filter { it.isFile }.forEach { saved ->
      saved.copyTo(File(tree, saved.relativeTo(old).path), overwrite = true)
    }
    dir.deleteRecursively()
    added.clear()
  }

  fun commit() {
    dir.deleteRecursively()
    added.clear()
  }

  /** Commits, keeping what the build replaced in [to] (with the rev it replaced), for Undo. */
  fun keep(to: File, revBefore: String) {
    to.deleteRecursively()
    check(dir.renameTo(to)) { "Couldn't keep the last change." }
    File(to, "rev").writeText(revBefore)
    added.clear()
  }
}
