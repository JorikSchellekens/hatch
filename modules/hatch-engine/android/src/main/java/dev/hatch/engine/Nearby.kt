package dev.hatch.engine

import android.content.Context
import android.util.Log
import com.google.android.gms.location.Geofence
import okhttp3.FormBody
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.sqrt

/**
 * "When I'm near a pharmacy" (a place trigger with "kind", SPEC 6.9): the
 * places of each kind around the phone, from OpenStreetMap, as geofences on
 * the nearest few.
 *
 * Privacy: the only thing that leaves the phone is one Overpass query for a
 * coarse box (a grid cell of CELL degrees, snapped, plus a margin, so many
 * nearby positions send the same box) and the kinds asked for. No account, no
 * id, no exact position; the server sees the phone's IP address, like any web
 * request. The answer is cached in rules/nearby.json and asked again only when
 * the phone leaves the "move" fence (MOVE_M around where it was) into another
 * cell, the kinds change, or the cache is older than MAX_AGE_MS.
 *
 * Kinds and their OpenStreetMap tags mirror core.mjs PLACE_KINDS.
 */
object Nearby {
  private const val TAG = Rules.TAG
  const val PREFIX = "k:"
  const val MOVE_ID = "k:move"
  /** The main public Overpass server, then a public mirror (the main one answers 502 when it is full: seen 2026-12-10). */
  private val OVERPASS = listOf("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter")
  /** After a failed lookup: wait 30 minutes, doubling up to 6 hours, so a busy server is not asked at every sync. */
  private const val BACKOFF_MS = 30 * 60_000L
  private const val BACKOFF_MAX_MS = 6 * 3_600_000L
  /** Grid cell (degrees) the query box is snapped to; the box is the cell plus MARGIN on each side. */
  private const val CELL = 0.05
  private const val MARGIN = 0.04
  private const val PER_KIND = 5
  private const val MAX_KINDS = 8
  private const val FENCE_M = 120f
  private const val MOVE_M = 2500f
  private const val MAX_AGE_MS = 14 * 86_400_000L

  val KINDS: Map<String, List<String>> = linkedMapOf(
    "pharmacy" to listOf("amenity=pharmacy", "shop=chemist"),
    "supermarket" to listOf("shop=supermarket"),
    "convenience" to listOf("shop=convenience"),
    "bakery" to listOf("shop=bakery"),
    "cafe" to listOf("amenity=cafe"),
    "restaurant" to listOf("amenity=restaurant"),
    "pub" to listOf("amenity=pub", "amenity=bar"),
    "gym" to listOf("leisure=fitness_centre", "leisure=sports_centre"),
    "station" to listOf("railway=station", "railway=halt", "station=subway"),
    "park" to listOf("leisure=park"),
    "library" to listOf("amenity=library"),
    "post" to listOf("amenity=post_office"),
    "atm" to listOf("amenity=atm"),
    "fuel" to listOf("amenity=fuel"),
    "hospital" to listOf("amenity=hospital"),
    "doctor" to listOf("amenity=doctors", "amenity=clinic"),
  )

  private fun file(ctx: Context) = File(Rules.dir(ctx), "nearby.json")
  @Volatile private var refreshing = false

  /** The kinds the enabled rules ask for, at most MAX_KINDS. */
  fun kindsOf(list: List<JSONObject>): List<String> =
    list.mapNotNull { r -> r.optJSONObject("when")?.takeIf { it.optString("type") == "place" }?.optString("kind")?.takeIf { it in KINDS } }
      .distinct().take(MAX_KINDS)

  /** The grid cell a position falls in: its south-west corner. */
  internal fun cell(lat: Double, lon: Double) = floor(lat / CELL) * CELL to floor(lon / CELL) * CELL

  internal fun meters(aLat: Double, aLon: Double, bLat: Double, bLon: Double): Double {
    val dy = (aLat - bLat) * 111_320.0
    val dx = (aLon - bLon) * 111_320.0 * cos(Math.toRadians((aLat + bLat) / 2))
    return sqrt(dx * dx + dy * dy)
  }

  /** The Overpass query for a box (s, w, n, e) and kinds. */
  internal fun query(s: Double, w: Double, n: Double, e: Double, kinds: List<String>): String {
    val box = "(%.4f,%.4f,%.4f,%.4f)".format(java.util.Locale.ROOT, s, w, n, e)
    val parts = kinds.flatMap { k -> KINDS[k].orEmpty() }.distinct().joinToString("") { tag ->
      val (key, value) = tag.split("=")
      "nwr[\"$key\"=\"$value\"]$box;"
    }
    // A 14 x 9 km box of central London had 382 pharmacies (measured 2026-12-10); cafes and restaurants are many more.
    return "[out:json][timeout:25];($parts);out center 4000;"
  }

  /** Overpass elements as {id, kind, name, lat, lon}. */
  internal fun parse(json: JSONObject, kinds: List<String>): JSONArray {
    val out = JSONArray()
    val els = json.optJSONArray("elements") ?: return out
    for (i in 0 until els.length()) {
      val el = els.optJSONObject(i) ?: continue
      val tags = el.optJSONObject("tags") ?: continue
      val kind = kinds.firstOrNull { k -> KINDS[k].orEmpty().any { t -> val (key, v) = t.split("="); tags.optString(key) == v } } ?: continue
      val lat = if (el.has("lat")) el.optDouble("lat") else el.optJSONObject("center")?.optDouble("lat") ?: continue
      val lon = if (el.has("lon")) el.optDouble("lon") else el.optJSONObject("center")?.optDouble("lon") ?: continue
      if (lat.isNaN() || lon.isNaN()) continue
      out.put(JSONObject().put("id", "${el.optString("type").take(1)}${el.optLong("id")}").put("kind", kind).put("name", tags.optString("name").take(40)).put("lat", lat).put("lon", lon))
    }
    return out
  }

  /** True when the cache answers [kinds] around (lat, lon). */
  private fun fresh(c: JSONObject, kinds: List<String>, lat: Double, lon: Double): Boolean {
    if (c.optLong("at") < System.currentTimeMillis() - MAX_AGE_MS) return false
    val have = c.optJSONArray("kinds")?.let { a -> (0 until a.length()).map { a.optString(it) }.toSet() } ?: return false
    if (!have.containsAll(kinds)) return false
    val (cl, cn) = cell(lat, lon)
    return c.optDouble("cellLat") == cl && c.optDouble("cellLon") == cn
  }

  /**
   * Asks OpenStreetMap for [kinds] around (lat, lon) when the cache does not
   * cover them. Blocking (network): call off the main thread. True when the
   * places changed.
   */
  fun refresh(ctx: Context, kinds: List<String>, lat: Double, lon: Double): Boolean {
    if (kinds.isEmpty() || refreshing) return false
    val cache = Rules.readJson(file(ctx))
    if (fresh(cache, kinds, lat, lon)) {
      // Same cell: only the move fence follows the phone.
      if (meters(cache.optDouble("lat"), cache.optDouble("lon"), lat, lon) < MOVE_M / 2) return false
      Rules.writeJson(file(ctx), cache.put("lat", lat).put("lon", lon))
      return true
    }
    val fails = cache.optInt("fails", 0)
    if (fails > 0 && System.currentTimeMillis() - cache.optLong("failAt") < minOf(BACKOFF_MS shl minOf(fails - 1, 8), BACKOFF_MAX_MS)) return false
    refreshing = true
    try {
      val (cl, cn) = cell(lat, lon)
      val q = query(cl - MARGIN, cn - MARGIN, cl + CELL + MARGIN, cn + CELL + MARGIN, kinds)
      val client = OkHttpClient.Builder().callTimeout(60, TimeUnit.SECONDS).build()
      var body: String? = null
      var last: Exception? = null
      for (url in OVERPASS) {
        try {
          val req = Request.Builder().url(url).header("User-Agent", "Hatch launcher").post(FormBody.Builder().add("data", q).build()).build()
          body = client.newCall(req).execute().use { r -> if (!r.isSuccessful) throw java.io.IOException("overpass ${r.code}") else r.body?.string().orEmpty() }
          break
        } catch (e: Exception) {
          last = e
        }
      }
      if (body == null) throw last ?: java.io.IOException("overpass")
      val places = parse(JSONObject(body), kinds)
      Rules.writeJson(
        file(ctx),
        JSONObject().put("at", System.currentTimeMillis()).put("cellLat", cl).put("cellLon", cn).put("lat", lat).put("lon", lon)
          .put("kinds", JSONArray(kinds)).put("places", places),
      )
      Log.i(TAG, "nearby: ${places.length()} places of ${kinds.joinToString()}")
      return true
    } catch (e: Exception) {
      Log.w(TAG, "nearby: OpenStreetMap lookup failed", e)
      Rules.writeJson(file(ctx), cache.put("fails", fails + 1).put("failAt", System.currentTimeMillis()))
      return false
    } finally {
      refreshing = false
    }
  }

  /** The geofences for [kinds]: the nearest PER_KIND of each, and the move fence. Empty when nothing is cached. */
  fun fences(ctx: Context, kinds: List<String>): List<Geofence> {
    if (kinds.isEmpty()) return emptyList()
    val c = Rules.readJson(file(ctx))
    val places = c.optJSONArray("places") ?: return emptyList()
    val lat = c.optDouble("lat")
    val lon = c.optDouble("lon")
    if (lat.isNaN() || lon.isNaN()) return emptyList()
    val all = (0 until places.length()).mapNotNull { places.optJSONObject(it) }
    val out = ArrayList<Geofence>()
    for (k in kinds) {
      all.filter { it.optString("kind") == k }
        .sortedBy { meters(lat, lon, it.optDouble("lat"), it.optDouble("lon")) }
        .take(PER_KIND)
        .forEach { p ->
          out += Geofence.Builder()
            .setRequestId("$PREFIX$k:${p.optString("id")}")
            .setCircularRegion(p.optDouble("lat"), p.optDouble("lon"), FENCE_M)
            .setExpirationDuration(Geofence.NEVER_EXPIRE)
            .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER or Geofence.GEOFENCE_TRANSITION_EXIT)
            .build()
        }
    }
    out += Geofence.Builder()
      .setRequestId(MOVE_ID)
      .setCircularRegion(lat, lon, MOVE_M)
      .setExpirationDuration(Geofence.NEVER_EXPIRE)
      .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_EXIT)
      .build()
    return out
  }

  /** "k:pharmacy:n123" -> (kind, the place's name or the kind). */
  fun describe(ctx: Context, requestId: String): Pair<String, String>? {
    val rest = requestId.removePrefix(PREFIX)
    val kind = rest.substringBefore(':')
    if (kind !in KINDS) return null
    val id = rest.substringAfter(':')
    val places = Rules.readJson(file(ctx)).optJSONArray("places") ?: JSONArray()
    val name = (0 until places.length()).mapNotNull { places.optJSONObject(it) }.firstOrNull { it.optString("id") == id }?.optString("name").orEmpty()
    return kind to name.ifEmpty { kind }
  }

  /** Forget the cache (no rule asks for kinds any more). */
  fun clear(ctx: Context) {
    file(ctx).delete()
  }
}
