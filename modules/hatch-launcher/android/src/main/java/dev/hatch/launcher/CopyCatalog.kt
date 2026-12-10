package dev.hatch.launcher

/**
 * The copy replaces the original (owner requirement). Launcher.listApps is the
 * one list the drawer, home, the kit and bar search read, so the swap happens
 * here:
 * - an active copy's row gets copyOf (the original's package) and edited, and
 *   shows the original's label under the original's key, so home, folders, the
 *   dock and the hidden list keep their place; launching and icons follow the
 *   row's package (the copy), and IconCache draws the original's icon;
 * - the original is left out while its copy is installed and active;
 * - a copy the person went back from (inactive) is left out;
 * - with all = true (Settings) every row stays, under its own key, marked.
 * If the copy is uninstalled, its row is gone and the original comes back on
 * its own. Pure JVM code: unit tested in CopyCatalogTest.
 */
internal object CopyCatalog {
  data class Copy(
    val original: String,
    /** False after "Back to the original". */
    val active: Boolean,
    /** The original was updated (Play Store) since the copy was made. */
    val originalUpdated: Boolean = false,
  )

  fun apply(rows: List<Map<String, Any?>>, copies: Map<String, Copy>, all: Boolean): List<Map<String, Any?>> {
    if (copies.isEmpty()) return rows
    fun personal(row: Map<String, Any?>) = row["work"] != true
    val originals = rows.filter { personal(it) }.groupBy { it["package"] as String }
    val installed = rows.filter { personal(it) && copies.containsKey(it["package"]) }.map { it["package"] as String }.toSet()
    // original package -> the copy that replaces it
    val replaced = installed.mapNotNull { pkg ->
      val copy = copies.getValue(pkg)
      if (copy.active && originals.containsKey(copy.original)) copy.original to pkg else null
    }.toMap()

    val out = ArrayList<Map<String, Any?>>(rows.size)
    val taken = HashSet<Any?>()
    for (row in rows) {
      val pkg = row["package"] as String
      val copy = if (personal(row)) copies[pkg] else null
      if (copy != null) {
        if (!copy.active && !all) continue
        val marked = row + mapOf(
          "copyOf" to copy.original,
          "edited" to true,
          "active" to copy.active,
          "originalUpdated" to copy.originalUpdated,
        )
        val twin = (if (copy.active && !all) twin(row, originals[copy.original].orEmpty()) else null)
          ?.takeIf { taken.add(it["key"]) }
        out += if (twin == null) marked else marked + mapOf("key" to twin["key"], "label" to twin["label"])
        continue
      }
      val by = if (personal(row)) replaced[pkg] else null
      if (by != null) {
        if (all) out += row + ("replacedBy" to by)
        continue
      }
      out += row
    }
    return out
  }

  /** The original's row for a copy's row: the same activity class, or the only one. */
  private fun twin(row: Map<String, Any?>, originals: List<Map<String, Any?>>): Map<String, Any?>? =
    originals.firstOrNull { it["activity"] == row["activity"] } ?: originals.singleOrNull()
}
