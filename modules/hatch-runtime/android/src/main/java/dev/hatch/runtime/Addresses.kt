package dev.hatch.runtime

import java.io.ByteArrayOutputStream
import java.io.File

/**
 * The one rule for every address an app hands to a library: a path, or a `file:` or
 * `content:` URI, in whatever form (SPEC 13). Libraries read the same text differently, so
 * every reading of it is asked about: as written and decoded, with and without what follows
 * `?`, `#` or `!`, and after each scheme (`jar:file:...`).
 *
 * It is asked for every string that goes to a native module, so text that is no address must
 * cost next to nothing: only what starts in a folder that can lead to files gets a look at the disk.
 */
class Addresses(
  private val files: PrivateFiles,
  /** The file behind one of Hatch's own content addresses; null when it has none (a blob), "" when unknown. */
  private val behind: (String) -> String?,
  /** May this app from someone else use another app's content address? */
  private val foreign: (address: String, by: PrivateFiles.Received) -> Boolean,
  private val hatch: String,
  /** The folders at the top of the phone through which private or shared files can be reached. */
  private val watched: Set<String> = WATCHED,
) {
  /** [named]: the address only says where; the library asks again for all it does there (AppGuard.check). */
  fun refuses(address: String, by: PrivateFiles.Received?, named: Boolean = false): Boolean {
    if (address.indexOf('/') < 0 && address.indexOf('%') < 0) return false
    // No file has a name this long: of a long text the start decides, and one that starts like a file is refused.
    val cut = address.length > LONG
    val ask = Ask(by, cut, named)
    var s = (if (cut) address.substring(0, LONG) else address).trim { it <= ' ' }
    repeat(DECODES) {
      if (reads(s, ask)) return true
      val next = decode(s)
      if (next == s) return false
      s = next
    }
    return true // encoded over and over: nobody means that
  }

  /** One question: who asks, and which files were already looked up for it (each costs a look at the disk). */
  private inner class Ask(val by: PrivateFiles.Received?, val cut: Boolean, val named: Boolean) {
    private val seen = HashSet<String>(4)
    fun refuses(path: String) = seen.add(path) && files.refuses(path, false, by) && !(named && by == null && files.holdsApps(path))
  }

  private fun reads(s: String, ask: Ask): Boolean {
    var rest = s
    // "jar:file:...", "url:file:...": what comes after each scheme is an address too.
    repeat(SCHEMES) {
      val colon = schemeEnd(rest)
      if (colon == 4 && rest.startsWith("data", ignoreCase = true)) return false
      if (path(rest, ask)) return true
      if (colon < 0) return false
      val scheme = rest.substring(0, colon).lowercase()
      val whole = rest
      rest = rest.substring(colon + 1)
      when (scheme) {
        "http", "https" -> return web(rest, ask)
        "content" -> return ask.cut || content(whole, rest, ask.by)
      }
      if (rest.startsWith("//") && path(afterHost(rest), ask)) return true
    }
    return true
  }

  /** Where the scheme [s] starts with ends, -1 when it has none. */
  private fun schemeEnd(s: String): Int {
    for (i in s.indices) {
      val c = s[i]
      if (c == ':') return if (i == 0) -1 else i
      if (!(c in 'a'..'z' || c in 'A'..'Z' || c in '0'..'9' || c == '+' || c == '.' || c == '-')) return -1
    }
    return -1
  }

  /** A web address is no file, but some libraries take only its path, or read this host as the phone itself. */
  private fun web(rest: String, ask: Ask): Boolean {
    val p = afterHost(rest)
    if (rest.startsWith("//filesystem.local", ignoreCase = true)) return path(p, ask)
    return candidates(p).any { files.inHatch(it) && ask.refuses(it) || (ask.by != null && !ask.by.files && files.onCard(it)) }
  }

  private fun content(s: String, rest: String, by: PrivateFiles.Received?): Boolean {
    val authority = rest.removePrefix("//").substringBefore('/').substringBefore('?').substringBefore('#').substringAfterLast('@').lowercase()
    if (authority == hatch || authority.startsWith("$hatch.")) return behind(s)?.let { it.isEmpty() || files.refuses(it, false, by) } ?: false
    return by != null && !foreign(s, by)
  }

  private fun path(p: String, ask: Ask): Boolean {
    if (ask.cut) return leadsSomewhere(p) || "/../" in p || p.trimStart('/', '.').length < 64
    return candidates(p).any(ask::refuses)
  }

  /** The files [p] can mean. Relative ones count from "/", where an Android app runs. */
  private fun candidates(p: String): List<String> {
    val out = ArrayList<String>(2)
    fun add(x: String) {
      if (!leadsSomewhere(x)) return
      val full = "/" + x.trimStart('/')
      out.add(full)
      // Some libraries work out ".." before the file system does, which is not the same once there is a link.
      if (full.contains("..")) out.add(File(full).normalize().path)
    }
    add(p)
    val end = p.indexOfFirst { it == '?' || it == '#' || it == '!' }
    if (end > 0) add(p.substring(0, end))
    return out
  }

  /** Does [p], or what is left of it once ".." is worked out, start in a folder worth a look? */
  private fun leadsSomewhere(p: String): Boolean {
    var i = 0
    val stack = ArrayList<String>(4)
    var found = false
    while (i <= p.length) {
      val j = p.indexOf('/', i).let { if (it < 0) p.length else it }
      val part = p.substring(i, j)
      when (part) {
        "", "." -> {}
        ".." -> {
          if (stack.isNotEmpty()) stack.removeAt(stack.size - 1)
        }
        else -> {
          stack.add(part)
          if (stack.size == 1 && part in watched) found = true
        }
      }
      // Plain text and long data stop here: an unknown first folder, and no way back out of it.
      if (!found && stack.size == 1 && p.indexOf("..", j) < 0) return false
      if (found) return true
      i = j + 1
    }
    return false
  }

  private fun afterHost(rest: String): String {
    if (!rest.startsWith("//")) return rest
    val slash = rest.indexOf('/', 2)
    return if (slash < 0) "" else rest.substring(slash)
  }

  companion object {
    private const val SCHEMES = 8
    private const val DECODES = 4
    private const val LONG = 16 * 1024
    private val WATCHED = setOf("data", "data_mirror", "sdcard", "storage", "mnt", "proc", "dev", "sys", "d", "acct", "config")

    /** %XX as UTF-8. Anything malformed stays as it is. */
    fun decode(s: String): String {
      if (s.indexOf('%') < 0) return s
      val out = StringBuilder(s.length)
      val bytes = ByteArrayOutputStream()
      var i = 0
      while (i < s.length) {
        val hi = if (s[i] == '%' && i + 2 < s.length) Character.digit(s[i + 1], 16) else -1
        val lo = if (hi >= 0) Character.digit(s[i + 2], 16) else -1
        if (lo >= 0) {
          bytes.write(hi * 16 + lo)
          i += 3
          continue
        }
        if (bytes.size() > 0) {
          out.append(bytes.toString("UTF-8"))
          bytes.reset()
        }
        out.append(s[i++])
      }
      if (bytes.size() > 0) out.append(bytes.toString("UTF-8"))
      return out.toString()
    }
  }
}
