package dev.hatch.runtime

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** Every way to write down a file that a native library may read (Addresses.kt). */
class AddressesTest {
  private val top = Files.createTempDirectory("hatch-addresses").toFile().canonicalFile
  private val data = File(top, "data")
  private val files = File(data, "files").apply { mkdirs() }
  private val cache = File(data, "cache").apply { mkdirs() }
  private val card = File(top, "card").apply { mkdirs() }
  private val rule = PrivateFiles(data, files, cache, card)
  private val content = mapOf("content://dev.hatch.files/secret" to "$files/hatch/key", "content://dev.hatch.files/own" to "$files/a.jpg", "content://dev.hatch.files/gone" to "", "content://dev.hatch.files/theirs" to "$files/stores/theirs/a")
  private val addresses = Addresses(rule, { content[it] }, { uri, _ -> uri.startsWith("content://media/picked/") }, "dev.hatch", setOf(top.path.substring(1).substringBefore('/'), "storage", "proc")) // on a phone "data" is among them; here the test's own folder
  private val theirs = PrivateFiles.Received("theirs") { false }

  private fun check(refused: Boolean, by: PrivateFiles.Received?, vararg all: String) = all.forEach { assertEquals(it.take(200), refused, addresses.refuses(it, by)) }

  /** [path] in every form some library reads it. */
  private fun forms(path: String): Array<String> {
    val hex = { s: String -> s.map { "%%%02x".format(it.code) }.joinToString("") }
    return arrayOf(
      path, " $path", "\n$path\t", "/$path", "//$path", "/.$path", "/x/..$path", path.substring(1), "./${path.substring(1)}",
      "file://$path", "file:$path", "file:/$path", "FILE://$path", "File:$path", "file://localhost$path", "file:///$path", "file://${path.substring(1)}",
      "file://$path?x=1", "file://$path#x", "$path?x", "$path#x", "$path!/x", "jar:file://$path!/a.png", "jar:file:$path!/a", "url:file://$path", "URL:$path",
      "file:///x/..$path", "file:///x/%2e%2e$path", "file://${path.replace("/", "%2F")}", "file://${hex(path)}", hex(path), hex(hex(path)), "file%3A%2F%2F$path",
      "http://filesystem.local$path", "https://filesystem.local$path", "http://example.com$path", "asset:$path", "foo://bar$path",
    )
  }

  @Test fun noFormReachesHatchsOwn() {
    check(true, null, *forms("$files/hatch/key"), *forms("$files/stores/notes/SQLite/a.db"), "content://dev.hatch.files/secret", "content://dev.hatch.files/gone")
    check(true, theirs, *forms("$files/hatch/key"), *forms("$files/a.jpg"), *forms("$files/stores/notes/a"), "content://dev.hatch.files/secret", "content://dev.hatch.files/own")
  }

  @Test fun anAppsOwnFilesAreFineInEveryForm() {
    check(false, null, *forms("$files/a.jpg"), *forms("$card/Download/a.jpg"), "content://dev.hatch.files/own", "content://media/external/images/1")
    check(false, theirs, *forms("$files/stores/theirs/a.jpg"), "content://dev.hatch.files/theirs")
  }

  /** `Paths.document` is a Directory, made from its address before anything is done with it. */
  @Test fun anOwnAppMayNameTheFolderOfItsFiles() {
    for (address in listOf("file://$files/", "file://$files", "$files/")) {
      assertEquals(address, false, addresses.refuses(address, null, named = true))
      assertEquals(address, true, addresses.refuses(address, null))
      assertEquals(address, true, addresses.refuses(address, theirs, named = true))
    }
    for (address in listOf("$data", "file://$files/hatch/", "file://$files/stores", "$files/../files/hatch"))
      assertEquals(address, true, addresses.refuses(address, null, named = true))
    assertEquals(true, rule.refuses("$files", false))
    assertEquals(false, addresses.refuses("file://$files/stores/theirs/", theirs, named = true))
  }

  @Test fun otherAppsContentNeedsAReason() {
    check(true, theirs, "content://media/external/images/1", "CONTENT://media/external/images/1", "content%3A%2F%2Fmedia/external/images/1", "content://com.android.contacts/contacts")
    check(false, theirs, "content://media/picked/1")
  }

  @Test fun textIsLeftAlone() = listOf(null, theirs).forEach {
    check(
      false, it,
      "", "hello", "50%", "100% / 20%", "a/b", "10:30", "2026-12-28T10:00:00/PT1H", "Buy milk: 2/3 done", "https://example.com/storage/photo.jpg", "https://example.com/a%20b?u=file:///x",
      "data:image/png;base64,/9j/4AAQ", "at file://$files/hatch/key", "{\"uri\":\"file://$files/hatch/key\"}", "asset:/fonts/a.ttf", "res:/123", "android.resource://dev.hatch/1", "M10 10 L20/20", "/9j/4AAQ" + "a/b".repeat(10_000), "one / two ".repeat(10_000), "Europe/London", "..", "/", "/system/fonts/Roboto.ttf",
    )
  }

  @Test fun aVeryLongAddressIsNoWayAround() {
    val many = "/".repeat(40_000)
    check(true, theirs, "$many$files/hatch/key", "file:$many$files/hatch/key", "/x/..".repeat(4_000) + "$files/hatch/key", "%2F".repeat(20_000) + "$files/hatch/key", files.path.replaceFirst("/files", "/files$many") + "hatch/key")
    check(true, null, "${files.parent}$many/files/hatch/key")
  }

  @Test fun aLinkIsFollowed() {
    val own = rule.filesOf("theirs").apply { mkdirs() }
    File(files, "hatch").mkdirs()
    Files.createSymbolicLink(File(own, "out").toPath(), File(files, "hatch").toPath())
    check(true, theirs, *forms("$own/out/key"))
  }

  /** Every string a library is given comes through here. Prints what it costs on this computer. */
  @Test fun textCostsNextToNothing() {
    val long = "word and more words, 100% of them: ".repeat(30_000) // 1 MB
    for ((name, text) in listOf("short text" to "Buy milk: 2/3 done", "web address" to "https://example.com/a/b.jpg?w=100", "picture as text" to "data:image/png;base64," + "iVBOR/w0KGgo".repeat(80_000), "long text" to long, "own file" to "file://$files/stores/theirs/a.jpg")) {
      val times = if (text.length > 1000) 200 else 2_000
      repeat(times) { addresses.refuses(text, theirs) }
      val start = System.nanoTime()
      repeat(times) { addresses.refuses(text, theirs) }
      println("address check, $name: ${(System.nanoTime() - start) / times} ns")
    }
  }
}
