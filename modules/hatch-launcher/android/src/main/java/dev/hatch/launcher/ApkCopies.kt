package dev.hatch.launcher

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Process
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import androidx.core.content.FileProvider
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

/** Local APK projects owned by the launcher. Each original gets one resumable project. */
internal object ApkCopies {
  private const val KEY_ALIAS = "hatch-app-copies"
  private val packageName = Regex("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+")
  private val copyName = Regex("dev\\.hatch\\.copy\\.c[0-9a-f]{32}")
  private val jobName = Regex("[0-9a-f]{32}")

  fun assistTarget(context: Context, pkg: String, uid: Int): Map<String, Any?>? {
    if (!packageName.matches(pkg) || pkg == context.packageName) return null
    val pm = context.packageManager
    val app = pm.getApplicationInfo(pkg, 0)
    if ((uid >= 0 && uid != app.uid) ||
      app.flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0) return null
    val original = if (copyName.matches(pkg)) {
      File(context.noBackupFilesDir, "app-copies").listFiles()
        ?.firstOrNull { it.isDirectory && runCatching { copyId(it) == pkg }.getOrDefault(false) }?.name
        ?: return null
    } else pkg
    return mapOf("pkg" to original, "name" to pm.getApplicationLabel(app).toString())
  }

  private fun prepare(context: Context, original: String, serial: Double?): File {
    require(serial == null || serial == Launcher.userSerial(Process.myUserHandle()).toDouble()) {
      "Apps in another Android profile can't be copied."
    }
    val project = project(context, original)
    if (project.isDirectory) return project
    val pm = context.packageManager
    val info = pm.getPackageInfo(original, 0)
    val app = requireNotNull(info.applicationInfo) { "This app isn't installed." }
    require(app.flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0) {
      "Android system apps can't be copied."
    }
    require(info.sharedUserId == null) { "Apps that share an Android user ID can't be copied." }

    val copyId = "dev.hatch.copy.c" + UUID.randomUUID().toString().replace("-", "")
    val parent = requireNotNull(project.parentFile)
    parent.mkdirs()
    val staged = Files.createTempDirectory(parent.toPath(), ".preparing-").toFile()
    try {
      val apk = snapshotApk(staged, app)
      check(pm.getPackageInfo(original, 0).lastUpdateTime == info.lastUpdateTime) {
        "The app updated while Hatch was copying it. Try again."
      }
      val source = File(staged, "project")
      ApkCopyProject.decode(apk, source)
      ApkCopyProject.setCopyIdentity(source, original, copyId)
      File(staged, "copy-id").writeText(copyId)
      File(staged, "current").writeText("project")
      apk.delete()
      move(staged, project)
      return project
    } finally {
      staged.deleteRecursively()
    }
  }

  @Synchronized
  fun begin(context: Context, original: String, serial: Double?): String {
    val project = prepare(context, original, serial)
    val current = revision(project)
    val id = UUID.randomUUID().toString().replace("-", "")
    val job = job(context, id)
    check(job.mkdirs()) { "Couldn't make room for the change." }
    try {
      File(project, current).copyRecursively(File(job, "project"), onError = { _, error -> throw error })
      File(job, "original").writeText(original)
      File(job, "base").writeText(current)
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

  @Synchronized
  fun build(context: Context, id: String) {
    val job = job(context, id)
    val original = File(job, "original").readText()
    val project = project(context, original)
    val copyId = copyId(project)
    val old = revision(project)
    check(File(job, "base").readText() == old) { "A newer change is already ready. Ask again to build on it." }
    check(File(job, "changed").isFile) { "No changes were made to the app." }
    val output = output(context, copyId, id)
    val dir = requireNotNull(output.parentFile).apply { mkdirs() }
    val staged = Files.createTempDirectory(dir.toPath(), ".building-").toFile()
    try {
      val raw = File(staged, "unsigned.apk")
      val signed = File(staged, "signed.apk")
      ApkCopyProject.build(File(job, "project"), raw, copyId)
      val signer = signer(copyId)
      ApkSigner.Builder(listOf(signer))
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
      val next = File(project, id)
      try {
        move(signed, output)
        move(File(job, "project"), next)
        write(File(project, "current")) { it.writeText(id) }
      } catch (error: Exception) {
        output.delete()
        next.deleteRecursively()
        throw error
      }
      File(project, old).deleteRecursively()
      output(context, copyId, old).delete()
    } finally {
      staged.deleteRecursively()
    }
  }

  fun install(activity: Activity, original: String) {
    val project = project(activity, original)
    val copyId = copyId(project)
    val output = output(activity, copyId, revision(project))
    check(output.isFile) { "Build your copy first." }
    val uri = FileProvider.getUriForFile(activity, activity.packageName + ".SharingFileProvider", output)
    activity.startActivity(Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(uri, "application/vnd.android.package-archive")
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    })
  }

  private fun snapshotApk(staged: File, app: ApplicationInfo): File {
    val base = File(app.sourceDir)
    val splits = app.splitSourceDirs.orEmpty()
    ApkCopyProject.checkArchive(base)
    if (splits.isEmpty()) return base.copyTo(File(staged, "input.apk"))
    val parts = File(staged, "parts").apply { mkdir() }
    base.copyTo(File(parts, "base.apk"))
    splits.forEachIndexed { index, path ->
      val split = File(path)
      ApkCopyProject.checkArchive(split)
      split.copyTo(File(parts, "split-$index.apk"))
    }
    val merged = File(staged, "input.apk")
    ApkCopyProject.merge(parts, merged)
    parts.deleteRecursively()
    return merged
  }

  private fun project(context: Context, original: String): File {
    require(packageName.matches(original) && original != context.packageName && !copyName.matches(original)) {
      "Choose an original Android app to copy."
    }
    return File(context.noBackupFilesDir, "app-copies/$original")
  }

  private fun job(context: Context, id: String): File {
    require(jobName.matches(id)) { "This edit couldn't be opened." }
    return File(context.noBackupFilesDir, "app-copy-work/$id")
  }

  private fun revision(project: File): String = File(project, "current").readText().also {
    check(it == "project" || jobName.matches(it)) { "This app copy couldn't be opened." }
  }

  private fun copyId(project: File): String {
    val file = File(project, "copy-id")
    check(file.isFile) { "Open the app for editing first." }
    return file.readText().also { check(copyName.matches(it)) { "This app copy couldn't be opened." } }
  }

  private fun write(target: File, update: (File) -> Unit) {
    val parent = requireNotNull(target.parentFile)
    check(!target.isDirectory && parent.isDirectory) { "Choose a file in an existing folder." }
    val temp = File.createTempFile(".edit-", null, parent)
    try {
      update(temp)
      move(temp, target)
    } finally {
      temp.delete()
    }
  }

  private fun move(from: File, to: File) {
    Files.move(from.toPath(), to.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
  }

  private fun output(context: Context, copyId: String, revision: String): File =
    File(context.cacheDir, "app-copies/$copyId/$revision.apk")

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
