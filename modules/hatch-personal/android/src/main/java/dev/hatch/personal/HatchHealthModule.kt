package dev.hatch.personal

import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByDurationRequest
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import dev.hatch.runtime.Grants
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.Duration
import java.time.Instant
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import kotlin.reflect.KClass

/**
 * hatch.health: Health Connect, read only (steps, sleep, heart rate, exercise).
 *
 * Two gates, in this order, both per kind of record (steps, sleep, heartRate,
 * exercise), never for all four at once:
 * 1. Hatch's grant "health:<kind>", per app (Grants.checkFor), asked natively.
 *    The ask names the kinds the app reads (HealthKinds: app.json "health" or
 *    its code), so an app that reads steps and sleep asks once for both. The
 *    old all-in-one "health" grant still counts for every kind.
 * 2. Health Connect's own permission for Hatch, requested for the same kinds
 *    only, so its sheet lists only what the app reads.
 *
 * Reads only work while Hatch is in front (Health Connect blocks background
 * reads without READ_HEALTH_DATA_IN_BACKGROUND, which Hatch does not ask for),
 * and only reach 30 days before Hatch was first allowed (no
 * READ_HEALTH_DATA_HISTORY).
 */
class HatchHealthModule : Module() {
  private val ctx: Context get() = Access.context(appContext)

  override fun definition() = ModuleDefinition {
    Name("HatchHealth")

    /** "available", "needsUpdate" (Health Connect must be installed or updated) or "unavailable". */
    Function("status") { status(ctx) }

    /**
     * True if this app may read the kinds of health data it uses (all four if
     * that is not known) and Health Connect allows Hatch. No prompt.
     */
    AsyncFunction("isAllowed") Coroutine { appId: String ->
      if (status(ctx) != "available") return@Coroutine false
      val kinds = HealthKinds.of(appId).ifEmpty { Grants.HEALTH_KINDS.toSet() }
      if (!kinds.all { Access.has(appContext, appId, Grants.health(it)) }) return@Coroutine false
      HealthConnectClient.getOrCreate(ctx).permissionController.getGrantedPermissions().containsAll(kinds.map { permission(it) })
    }

    /** Opens Health Connect (to connect Samsung Health or a watch, or manage access). */
    Function("openSettings") {
      val action = if (Build.VERSION.SDK_INT >= 34) "android.health.connect.action.HEALTH_HOME_SETTINGS" else "androidx.health.ACTION_HEALTH_CONNECT_SETTINGS"
      try {
        ctx.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (_: Exception) {
        false
      }
    }

    /** Step totals per bucket: "day" (local days), "hour", or "total". */
    AsyncFunction("steps") Coroutine { appId: String, from: Double, to: Double, bucket: String ->
      val c = ready(appId, "steps")
      val start = Instant.ofEpochMilli(from.toLong())
      val end = Instant.ofEpochMilli(to.toLong())
      guard {
        when (bucket) {
          "total" -> {
            val r = c.aggregate(AggregateRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(start, end), emptySet()))
            listOf(mapOf("start" to from, "end" to to, "count" to (r[StepsRecord.COUNT_TOTAL] ?: 0L).toDouble()))
          }
          "hour" -> c.aggregateGroupByDuration(
            AggregateGroupByDurationRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(start, end), Duration.ofHours(1), emptySet())
          ).map {
            mapOf(
              "start" to it.startTime.toEpochMilli().toDouble(),
              "end" to it.endTime.toEpochMilli().toDouble(),
              "count" to (it.result[StepsRecord.COUNT_TOTAL] ?: 0L).toDouble(),
            )
          }
          else -> {
            val zone = ZoneId.systemDefault()
            c.aggregateGroupByPeriod(
              AggregateGroupByPeriodRequest(
                setOf(StepsRecord.COUNT_TOTAL),
                TimeRangeFilter.between(LocalDateTime.ofInstant(start, zone), LocalDateTime.ofInstant(end, zone)),
                Period.ofDays(1),
                emptySet(),
              )
            ).map {
              mapOf(
                "start" to it.startTime.atZone(zone).toInstant().toEpochMilli().toDouble(),
                "end" to it.endTime.atZone(zone).toInstant().toEpochMilli().toDouble(),
                "count" to (it.result[StepsRecord.COUNT_TOTAL] ?: 0L).toDouble(),
              )
            }
          }
        }
      }
    }

    /** Sleep sessions that overlap the range, with their stages. */
    AsyncFunction("sleep") Coroutine { appId: String, from: Double, to: Double ->
      val c = ready(appId, "sleep")
      guard {
        readAll(c, SleepSessionRecord::class, from, to, MAX_RECORDS).map { s ->
          mapOf(
            "start" to s.startTime.toEpochMilli().toDouble(),
            "end" to s.endTime.toEpochMilli().toDouble(),
            "title" to s.title,
            "stages" to s.stages.map {
              mapOf("start" to it.startTime.toEpochMilli().toDouble(), "end" to it.endTime.toEpochMilli().toDouble(), "stage" to stageName(it.stage))
            },
            "source" to s.metadata.dataOrigin.packageName,
          )
        }
      }
    }

    /** Heart rate samples, oldest first (at most MAX_SAMPLES). */
    AsyncFunction("heartRate") Coroutine { appId: String, from: Double, to: Double ->
      val c = ready(appId, "heartRate")
      guard {
        val out = ArrayList<Map<String, Any?>>()
        for (r in readAll(c, HeartRateRecord::class, from, to, MAX_RECORDS)) {
          for (s in r.samples) {
            val t = s.time.toEpochMilli().toDouble()
            if (t < from || t > to) continue
            out.add(mapOf("time" to t, "bpm" to s.beatsPerMinute.toDouble()))
            if (out.size >= MAX_SAMPLES) return@guard out
          }
        }
        out
      }
    }

    /** Exercise sessions (workouts) that overlap the range. */
    AsyncFunction("exercise") Coroutine { appId: String, from: Double, to: Double ->
      val c = ready(appId, "exercise")
      guard {
        readAll(c, ExerciseSessionRecord::class, from, to, MAX_RECORDS).map { e ->
          mapOf(
            "start" to e.startTime.toEpochMilli().toDouble(),
            "end" to e.endTime.toEpochMilli().toDouble(),
            "type" to exerciseName(e.exerciseType),
            "title" to e.title,
            "source" to e.metadata.dataOrigin.packageName,
          )
        }
      }
    }
  }

  /** Both gates for one kind of record ("steps", "sleep", ...); returns the client. */
  private suspend fun ready(appId: String, kind: String): HealthConnectClient {
    val cap = Grants.health(kind)
    // The app's other kinds join the first ask, so it asks once, for only what it reads.
    var uses: Set<String>? = null
    fun usesNow() = uses ?: (HealthKinds.of(appId) + kind).also { uses = it }
    val others = if (Access.has(appContext, appId, cap)) emptyList() else usesNow().map { Grants.health(it) }
    val id = Access.require(appContext, appId, cap, others)
    when (status(ctx)) {
      "needsUpdate" -> throw CodedException("ERR_HEALTH_UPDATE", "Health Connect needs to be installed or updated", null)
      "unavailable" -> throw CodedException("ERR_HEALTH_UNAVAILABLE", "Health Connect is not on this phone", null)
    }
    val client = HealthConnectClient.getOrCreate(ctx)
    val needed = permission(kind)
    askLock.withLock {
      val granted = client.permissionController.getGrantedPermissions()
      if (needed !in granted) {
        // Health Connect's sheet: this kind, plus the app's other kinds it was allowed, nothing more.
        val ask = usesNow().filter { it == kind || Access.has(appContext, appId, Grants.health(it)) }
          .map { permission(it) }
          .filter { it !in granted }
          .toSet()
        val activity = Access.componentActivity(appContext, id, "ERR_HEALTH_PERMISSION")
        val now = Access.launch(activity, PermissionController.createRequestPermissionResultContract(), ask)
        if (needed !in now) throw CodedException("ERR_HEALTH_PERMISSION", "Health Connect did not allow Hatch to read this", null)
      }
    }
    return client
  }

  private suspend fun <T> guard(block: suspend () -> T): T = try {
    block()
  } catch (e: CodedException) {
    throw e
  } catch (e: SecurityException) {
    throw CodedException("ERR_HEALTH_PERMISSION", "Health Connect refused: ${e.message}", e)
  } catch (e: Exception) {
    throw CodedException("ERR_HEALTH", "Health Connect did not answer: ${e.message}", e)
  }

  private suspend fun <T : Record> readAll(c: HealthConnectClient, type: KClass<T>, from: Double, to: Double, max: Int): List<T> {
    val out = ArrayList<T>()
    var token: String? = null
    val range = TimeRangeFilter.between(Instant.ofEpochMilli(from.toLong()), Instant.ofEpochMilli(to.toLong()))
    do {
      val page = c.readRecords(ReadRecordsRequest(type, range, emptySet(), true, 1000, token))
      out.addAll(page.records)
      token = page.pageToken?.takeIf { it.isNotEmpty() }
    } while (token != null && out.size < max)
    return if (out.size > max) out.subList(0, max) else out
  }

  companion object {
    private const val MAX_RECORDS = 5000
    private const val MAX_SAMPLES = 20000
    private val askLock = Mutex()

    /** Health Connect's read permission for one kind (Grants.HEALTH_KINDS). */
    fun permission(kind: String): String = HealthPermission.getReadPermission(recordOf(kind))

    fun recordOf(kind: String): KClass<out Record> = when (kind) {
      "steps" -> StepsRecord::class
      "sleep" -> SleepSessionRecord::class
      "heartRate" -> HeartRateRecord::class
      "exercise" -> ExerciseSessionRecord::class
      else -> throw CodedException("ERR_HEALTH", "Unknown kind of health data: $kind", null)
    }

    fun status(ctx: Context): String = when (HealthConnectClient.getSdkStatus(ctx)) {
      HealthConnectClient.SDK_AVAILABLE -> "available"
      HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "needsUpdate"
      else -> "unavailable"
    }

    fun stageName(s: Int): String = when (s) {
      SleepSessionRecord.STAGE_TYPE_AWAKE, SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED -> "awake"
      SleepSessionRecord.STAGE_TYPE_OUT_OF_BED -> "outOfBed"
      SleepSessionRecord.STAGE_TYPE_LIGHT -> "light"
      SleepSessionRecord.STAGE_TYPE_DEEP -> "deep"
      SleepSessionRecord.STAGE_TYPE_REM -> "rem"
      SleepSessionRecord.STAGE_TYPE_SLEEPING -> "asleep"
      else -> "unknown"
    }

    fun exerciseName(t: Int): String = when (t) {
      ExerciseSessionRecord.EXERCISE_TYPE_RUNNING, ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "running"
      ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "walking"
      ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "hiking"
      ExerciseSessionRecord.EXERCISE_TYPE_BIKING, ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "cycling"
      ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL, ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "swimming"
      ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING, ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "strength"
      ExerciseSessionRecord.EXERCISE_TYPE_YOGA -> "yoga"
      ExerciseSessionRecord.EXERCISE_TYPE_PILATES -> "pilates"
      ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "hiit"
      ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL -> "elliptical"
      ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE -> "rowing"
      ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING, ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE -> "stairs"
      ExerciseSessionRecord.EXERCISE_TYPE_DANCING -> "dancing"
      ExerciseSessionRecord.EXERCISE_TYPE_TENNIS -> "tennis"
      else -> "other"
    }
  }
}
