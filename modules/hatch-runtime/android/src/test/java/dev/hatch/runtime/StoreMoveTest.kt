package dev.hatch.runtime

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.io.IOException
import java.nio.file.Files

/** Who gets which old secret and database, once, and what a stop in the middle leaves (StoreMove.kt). */
class StoreMoveTest {
  private class Phone {
    val files: File = Files.createTempDirectory("hatch-move").toFile().canonicalFile
    val secrets = sortedMapOf<String, String>()
    var apps = listOf<StoreMove.App>()
    val store = object : StoreMove.Secrets {
      override fun names() = secrets.keys.toSet()
      override fun has(name: String) = name in secrets
      override fun change(copy: List<Pair<String, String>>, remove: List<String>) {
        copy.forEach { (from, to) -> secrets[to] = secrets.getValue(from) }
        remove.forEach(secrets::remove)
      }
    }

    fun database(name: String, text: String = name, vararg ends: String = arrayOf("")) = ends.forEach { File(files, "SQLite/$name$it").apply { parentFile!!.mkdirs() }.writeText(text + it) }
    fun own(id: String, code: String?) = apply { apps = apps + StoreMove.App(id, false, code) }
    fun theirs(id: String, code: String?) = apply { apps = apps + StoreMove.App(id, true, code) }
    fun start() = StoreMove(files, store) { apps }
    fun has(app: String, name: String) = File(files, "stores/$app/SQLite/$name").let { if (it.isFile) it.readText() else null }
    fun old(name: String) = File(files, "SQLite/$name").exists()
    /** Everything there is, but for Hatch's record. */
    fun all() = files.walkTopDown().filter { it.isFile && it.name != StoreMove.RECORD }.associate { it.relativeTo(files).path to it.readText() }.toSortedMap() to secrets.toMap()
  }

  private val sql = { name: String -> "require('expo-sqlite').openDatabaseSync(\"$name\")" }
  private val key = { name: String -> "require('expo-secure-store').getItem('$name')" }

  @Test fun theOnlyAppThatCanHaveUsedItGetsEverything() {
    val p = Phone().own("notes", sql("notes.db")).own("todo", "nothing")
    p.database("notes.db", "n", "", "-wal", "-shm")
    p.database("made-up-7.db")
    p.database("deep/er.db")
    p.start().run()
    assertEquals("n", p.has("notes", "notes.db"))
    assertEquals("n-wal", p.has("notes", "notes.db-wal"))
    assertEquals("made-up-7.db", p.has("notes", "made-up-7.db"))
    assertEquals("deep/er.db", p.has("notes", "deep/er.db"))
    assertFalse(p.old("notes.db") || p.old("notes.db-wal") || p.old("made-up-7.db"))
    assertEquals(null, p.has("todo", "notes.db"))
  }

  @Test fun twoOwnAppsWithTheSameNameEachGoOnWithIt() {
    val p = Phone().own("a", sql("data.db") + key("token")).own("b", sql("data.db") + key("token"))
    p.database("data.db")
    p.secrets["key_v1-token"] = "x"
    p.start().run()
    for (app in listOf("a", "b")) {
      assertEquals("data.db", p.has(app, "data.db"))
      assertEquals("x", p.secrets["app/$app/key_v1-token"])
    }
    File(p.files, "stores/a/SQLite/data.db").writeText("changed")
    assertEquals("data.db", p.has("b", "data.db"))
  }

  @Test fun anAppFromSomeoneElseGainsNothingByNamingIt() {
    val named = sql("diary.db") + key("token") + "'diary-7.db'"
    // An own app that uses it, one that is removed, or another one from someone else: each may be whose it is.
    for (other in listOf<Phone.() -> Unit>({ own("diary", sql("diary.db") + key("token")) }, { own("gone", null) }, { theirs("gone", null) }, { theirs("two", named) }, { own("computed", "expo-sqlite expo-secure-store") })) {
      val p = Phone().theirs("sent", named).apply(other)
      p.database("diary.db")
      p.database("diary-7.db")
      p.secrets["key_v1-token"] = "x"
      val move = p.start()
      move.run()
      assertEquals(null, p.has("sent", "diary.db"))
      assertEquals(null, p.has("sent", "diary-7.db"))
      assertTrue(p.secrets.keys.none { it.startsWith("app/sent/") })
      assertTrue(p.old("diary.db") && "old/key_v1-token" in p.secrets)
    }
  }

  @Test fun anAppFromSomeoneElseThatUsedItAloneKeepsIt() {
    val p = Phone().own("todo", "nothing").theirs("sent", sql("s.db") + key("token"))
    p.database("s.db")
    p.secrets["key_v1-token"] = "x"
    p.start().run()
    assertEquals("s.db", p.has("sent", "s.db"))
    assertEquals(mapOf("app/sent/key_v1-token" to "x"), p.secrets.toMap())
  }

  @Test fun namesMadeWhileRunningAreFoundWhenAsked() {
    val p = Phone().own("a", sql("a.db")).own("b", "expo-sqlite expo-secure-store").own("c", key("c"))
    p.database("year-2026.db", "y", "", "-wal")
    p.secrets["svc-pin"] = "1"
    p.start().run()
    val move = p.start()
    val path = File(move.databases("b"), "year-2026.db")
    move.askDatabase("b", path)
    move.askSecret("b", listOf("svc-pin", "pin"))
    assertEquals("y", p.has("b", "year-2026.db"))
    assertEquals("y-wal", p.has("b", "year-2026.db-wal"))
    assertEquals("1", p.secrets["app/b/svc-pin"])
    // What the app deletes since does not come back, also after the next start.
    path.delete()
    p.secrets.remove("app/b/svc-pin")
    p.start().run { askDatabase("b", path); askSecret("b", listOf("svc-pin", "pin")) }
    assertEquals(null, p.has("b", "year-2026.db"))
    assertFalse("app/b/svc-pin" in p.secrets)
    // An app that came later was not using it.
    p.start().askDatabase("new", File(move.databases("new"), "year-2026.db"))
    assertEquals(null, p.has("new", "year-2026.db"))
  }

  @Test fun whatWasGivenAndDeletedDoesNotComeBack() {
    val p = Phone().own("a", sql("a.db")).own("b", sql("b.db"))
    p.database("a.db")
    val move = p.start()
    move.run()
    val path = File(move.databases("a"), "a.db")
    assertTrue(path.delete())
    move.askDatabase("a", path)
    assertFalse(path.exists())
  }

  @Test fun hatchsOwnValuesStay() {
    val p = Phone().own("a", key("hatch.onboarded"))
    p.secrets["key_v1-hatch.onboarded"] = "1"
    p.secrets["key_v1-hatch.spokenReplies"] = "1"
    p.start().run()
    assertEquals(setOf("key_v1-hatch.onboarded", "key_v1-hatch.spokenReplies"), p.secrets.keys.toSet())
  }

  @Test fun appsThatCannotBeListedPutItOff() {
    val p = Phone()
    p.database("a.db")
    val move = StoreMove(p.files, p.store) { throw IOException("no access") }
    try {
      move.run()
      fail("should have thrown")
    } catch (_: IOException) {
    }
    assertTrue(p.old("a.db"))
    p.own("a", sql("a.db")).start().run()
    assertEquals("a.db", p.has("a", "a.db"))
  }

  @Test fun aRestoreThatIsNotInPlaceYetPutsItOff() {
    val p = Phone().own("a", sql("a.db"))
    p.database("a.db")
    val plan = File(p.files, "hatch/restore.json").apply { parentFile!!.mkdirs(); writeText("""{"step":"in"}""") }
    try {
      p.start().run()
      fail("should have thrown")
    } catch (_: IOException) {
    }
    assertTrue(p.old("a.db"))
    plan.writeText("""{"step":"done"}""")
    p.start().run()
    assertEquals("a.db", p.has("a", "a.db"))
  }

  /** The databases come with the backup; the phone's own old secrets are not up for whoever came with it. */
  @Test fun aRestoredBackupFromBeforeTheMoveIsDecidedAboutAgain() {
    val p = Phone().own("a", sql("a.db")).own("b", sql("b.db"))
    p.secrets["key_v1-k"] = "mine"
    p.start().run()
    assertEquals(setOf("old/key_v1-k"), p.secrets.keys.toSet())
    File(p.files, "stores").deleteRecursively()
    p.database("c.db")
    val after = StoreMove(p.files, p.store) { listOf(StoreMove.App("theirs", true, sql("c.db") + key("k"))) }
    after.run()
    assertEquals("c.db", p.has("theirs", "c.db"))
    assertEquals(setOf("old/key_v1-k"), p.secrets.keys.toSet())
  }

  private fun busy(only: Boolean) = Phone().own("a", sql("one.db") + key("k1") + key("k2")).apply {
    if (!only) own("b", sql("one.db") + sql("two.db") + key("k1"))
    database("one.db", "1", "", "-wal", "-shm")
    database("two.db", "2", "", "-journal")
    secrets["key_v1-k1"] = "x"
    secrets["key_v1-k2"] = "y"
    secrets["key_v1-k3"] = "z"
  }

  @Test fun aStopAnywhereEndsTheSame() {
    for (only in listOf(true, false)) {
      val wanted = busy(only).apply { start().run() }.all()
      var at = 0
      while (true) {
        val p = busy(only)
        var step = 0
        val stopped = try {
          p.start().apply { before = { if (step++ == at) throw IOException("stopped") } }.run()
          false
        } catch (_: IOException) {
          true
        }
        // Nothing is lost in between: every old item is still in one place or the other.
        val (disk, store) = p.all()
        for (text in listOf("1", "1-wal", "1-shm", "2", "2-journal")) assertTrue("$at $text", text in disk.values)
        assertTrue(store.values.containsAll(listOf("x", "y", "z")))
        p.start().run()
        assertEquals("$only, stopped at $at", wanted, p.all())
        if (!stopped) break
        at++
      }
      assertTrue("$at", at >= 8)
      println("move: stopped at each of $at steps")
    }
  }

  @Test fun aStopWhileAskingStartsOver() {
    var at = 0
    while (true) {
      val p = busy(false)
      p.start().run()
      val path = File(p.files, "stores/a/SQLite/two.db")
      var step = 0
      val stopped = try {
        p.start().apply { before = { if (step++ == at) throw IOException("stopped") } }.askDatabase("a", path)
        false
      } catch (_: IOException) {
        true
      }
      p.start().askDatabase("a", path)
      assertEquals("2", path.readText())
      assertEquals("2-journal", File("$path-journal").readText())
      if (!stopped) break
      at++
    }
    assertEquals(3, at)
  }

  /** How long the one time takes. Prints it: 30 apps of 400 KB, 10 databases of 1 MB, 20 secrets. */
  @Test fun howLongItTakes() {
    val p = Phone()
    val filler = "function a(b){return b}".repeat(400_000 / 23)
    for (i in 0 until 30) p.own("app$i", filler + (if (i % 3 == 0) sql("db$i.db") + key("k$i") else ""))
    for (i in 0 until 10) p.database("db$i.db", "x".repeat(1_000_000))
    for (i in 0 until 20) p.secrets["key_v1-k$i"] = "x"
    val start = System.nanoTime()
    p.start().run()
    val first = System.nanoTime()
    p.start().run()
    println("move: the one time ${(first - start) / 1_000_000} ms, every start after ${(System.nanoTime() - first) / 1000} us")
  }
}
