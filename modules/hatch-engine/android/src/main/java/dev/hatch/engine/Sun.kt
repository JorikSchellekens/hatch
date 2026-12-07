package dev.hatch.engine

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.PI
import kotlin.math.acos
import kotlin.math.cos
import kotlin.math.roundToLong
import kotlin.math.sin
import kotlin.math.tan

/**
 * Sunrise and sunset for rules with a "sun" trigger (SPEC 6.9). The NOAA
 * approximation, the same as hatchd/src/rules/core.mjs sunTimes (tested there
 * against published tables): good to about a minute away from the poles.
 */
object Sun {
  private const val DAY_MS = 86_400_000L

  /** (sunrise, sunset) in epoch ms for the local calendar [day] at lat/lon; null for polar day or night. */
  fun times(day: LocalDate, lat: Double, lon: Double): Pair<Long, Long>? {
    val rad = PI / 180
    val g = 2 * PI / 365 * (day.dayOfYear - 1)
    val eqTime = 229.18 * (0.000075 + 0.001868 * cos(g) - 0.032077 * sin(g) - 0.014615 * cos(2 * g) - 0.040849 * sin(2 * g))
    val decl = 0.006918 - 0.399912 * cos(g) + 0.070257 * sin(g) - 0.006758 * cos(2 * g) + 0.000907 * sin(2 * g) - 0.002697 * cos(3 * g) + 0.00148 * sin(3 * g)
    val cosH = cos(90.833 * rad) / (cos(lat * rad) * cos(decl)) - tan(lat * rad) * tan(decl)
    if (cosH > 1 || cosH < -1) return null
    val ha = acos(cosH) / rad
    val riseMin = 720 - 4 * (lon + ha) - eqTime
    val setMin = 720 - 4 * (lon - ha) - eqTime
    val utcMidnight = day.toEpochDay() * DAY_MS
    return (utcMidnight + (riseMin * 60_000).roundToLong()) to (utcMidnight + (setMin * 60_000).roundToLong())
  }

  /** The first sunrise/sunset (+ offset minutes) after [after] on one of [days] (1 = Mon), or null. */
  fun next(event: String, offsetMin: Int, days: Set<Int>, after: Long, lat: Double, lon: Double, zone: ZoneId): Long? {
    val start = Instant.ofEpochMilli(after).atZone(zone).toLocalDate()
    for (i in 0..8) {
      val d = start.plusDays(i.toLong())
      if (days.isNotEmpty() && d.dayOfWeek.value !in days) continue
      val (rise, set) = times(d, lat, lon) ?: continue
      val ms = (if (event == "sunrise") rise else set) + offsetMin * 60_000L
      if (ms > after) return ms
    }
    return null
  }
}
