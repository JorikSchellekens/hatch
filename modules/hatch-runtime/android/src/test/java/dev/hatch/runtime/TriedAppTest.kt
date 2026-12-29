package dev.hatch.runtime

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** An app someone tries: what it keeps is its own from the start, stays when it is kept, and goes when it is not. */
class TriedAppTest {
  private val data = Files.createTempDirectory("hatch-tried").toFile().canonicalFile
  private val files = File(data, "files").apply { mkdirs() }
  private val cache = File(data, "cache").apply { mkdirs() }
  private val guard = PrivateFiles(data, files, cache, File(data.parentFile, "card"))
  private val secrets = sortedMapOf("hatch.onboard" to "1")
  private val move = StoreMove(files, object : StoreMove.Secrets {
    override fun names() = secrets.keys.toSet()
    override fun has(name: String) = name in secrets
    override fun change(copy: List<Pair<String, String>>, remove: List<String>) {
      copy.forEach { (from, to) -> secrets[to] = secrets.getValue(from) }
      remove.forEach(secrets::remove)
    }
  }) { emptyList() }
  private val record = File(files, "hatch/received.json").apply { parentFile!!.mkdirs() }

  private fun write(f: File, text: String) = f.apply { parentFile!!.mkdirs() }.writeText(text)

  /** What an app enters while it is open, where AppStores has it kept. */
  private fun use(id: String) {
    move.run()
    write(File(guard.filesOf(id), "photo.jpg"), id)
    write(File(move.databases(id), "a.db"), id)
    write(File(guard.cacheOf(id), "ImagePicker/a.jpg"), id)
    write(File(cache, "share-in/$id/1/a.jpg"), id)
    secrets[StoreMove.secret(id, "token")] = id
  }

  private fun all() = data.walkTopDown().filter { it.isFile && it != record }.associate { it.relativeTo(data).path to it.readText() }.toSortedMap() to secrets.toMap()

  private fun trying(vararg ids: String) = record.writeText(JSONObject().apply { ids.forEach { put(it, JSONObject().put("name", it).put("trial", JSONObject().put("at", 1))) } }.toString())

  @Test fun aKeptAppKeepsWhatWasEnteredWhileTryingIt() {
    trying("tips", "chess")
    use("tips")
    val before = all()
    ReceivedApps.endTrial(record, "tips")
    assertEquals(before, all())
    val now = JSONObject(record.readText())
    assertFalse(now.getJSONObject("tips").has("trial"))
    assertFalse("still someone else's", now.getJSONObject("tips").has("local"))
    assertTrue("the other one is still being tried", now.getJSONObject("chess").has("trial"))
    // It reaches the same places after.
    val tips = PrivateFiles.Received("tips") { false }
    assertFalse(guard.refuses("${guard.filesOf("tips")}/photo.jpg", true, tips))
  }

  @Test fun oneNotKeptLeavesNothingAndTheOthersStay() {
    use("tips2")
    use("notes")
    val outside = File(data, "outside/a").also { write(it, "stays") }
    val before = all()
    use("tips")
    Files.createSymbolicLink(File(guard.filesOf("tips"), "link").toPath(), outside.parentFile!!.toPath())
    move.forget("tips")
    assertTrue(guard.forget("tips"))
    assertEquals(before, all())
    assertFalse(guard.filesOf("tips").exists() || guard.cacheOf("tips").exists())
    // Again is fine: a first time that stopped half way is finished the next.
    move.forget("tips")
    assertTrue(guard.forget("tips"))
    assertEquals(before, all())
  }
}
