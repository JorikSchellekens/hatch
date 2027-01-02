package dev.hatch.personal

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.provider.CalendarContract
import dev.hatch.runtime.Grants
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.io.File
import java.util.TimeZone

/**
 * hatch.calendar: read events with the "calendar" grant; add events, and
 * change or delete only the events this app added, with the separate
 * "calendarWrite" grant. Both asked per app, natively (Access.require).
 *
 * Which events an app added is kept in Hatch's private storage
 * (files/hatch/calendar/<appId>.json), never in the app's own folder.
 */
class HatchCalendarModule : Module() {
  private val ctx: Context get() = Access.context(appContext)

  override fun definition() = ModuleDefinition {
    Name("HatchCalendar")

    /** May this app read the calendar now? Never asks. */
    Function("allowed") { appId: String ->
      Access.has(appContext, appId, Grants.CALENDAR) && Access.hasAndroid(ctx, Manifest.permission.READ_CALENDAR)
    }

    AsyncFunction("calendars") Coroutine { appId: String ->
      Access.require(appContext, appId, Grants.CALENDAR)
      Access.requireAndroid(appContext, "ERR_CALENDAR_PERMISSION", "your calendar", Manifest.permission.READ_CALENDAR)
      withContext(Dispatchers.IO) { calendars(ctx) }
    }

    /** Event occurrences between from and to (repeating events expanded), by start time. */
    AsyncFunction("events") Coroutine { appId: String, from: Double, to: Double, calendarIds: List<String>? ->
      Access.require(appContext, appId, Grants.CALENDAR)
      Access.requireAndroid(appContext, "ERR_CALENDAR_PERMISSION", "your calendar", Manifest.permission.READ_CALENDAR)
      withContext(Dispatchers.IO) { events(ctx, from.toLong(), to.toLong(), calendarIds?.toSet()) }
    }

    /** Adds an event; resolves with its id. */
    AsyncFunction("addEvent") Coroutine { appId: String, event: Map<String, Any> ->
      val id = Access.require(appContext, appId, Grants.CALENDAR_WRITE)
      Access.requireAndroid(appContext, "ERR_CALENDAR_PERMISSION", "your calendar", Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
      withContext(Dispatchers.IO) {
        val calId = (event["calendarId"] as? String)?.toLongOrNull() ?: defaultCalendar(ctx)
          ?: throw CodedException("ERR_CALENDAR_NONE", "There is no calendar on this phone that can take new events", null)
        val v = values(event, insert = true)
        v.put(CalendarContract.Events.CALENDAR_ID, calId)
        val uri = ctx.contentResolver.insert(CalendarContract.Events.CONTENT_URI, v)
          ?: throw CodedException("ERR_CALENDAR", "The calendar did not take the event", null)
        val eventId = ContentUris.parseId(uri)
        owned(ctx, id, add = eventId)
        eventId.toString()
      }
    }

    /** Changes an event this app added. */
    AsyncFunction("updateEvent") Coroutine { appId: String, eventId: String, patch: Map<String, Any> ->
      val id = Access.require(appContext, appId, Grants.CALENDAR_WRITE)
      Access.requireAndroid(appContext, "ERR_CALENDAR_PERMISSION", "your calendar", Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
      withContext(Dispatchers.IO) {
        val eid = ownedId(ctx, id, eventId)
        val v = values(patch, insert = false)
        if (v.size() > 0) {
          ctx.contentResolver.update(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, eid), v, null, null)
        }
        true
      }
    }

    /** Deletes an event this app added. */
    AsyncFunction("deleteEvent") Coroutine { appId: String, eventId: String ->
      val id = Access.require(appContext, appId, Grants.CALENDAR_WRITE)
      Access.requireAndroid(appContext, "ERR_CALENDAR_PERMISSION", "your calendar", Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
      withContext(Dispatchers.IO) {
        val eid = ownedId(ctx, id, eventId)
        ctx.contentResolver.delete(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, eid), null, null)
        owned(ctx, id, remove = eid)
        true
      }
    }
  }

  companion object {
    fun calendars(ctx: Context): List<Map<String, Any?>> {
      val cols = arrayOf(
        CalendarContract.Calendars._ID,
        CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
        CalendarContract.Calendars.ACCOUNT_NAME,
        CalendarContract.Calendars.CALENDAR_COLOR,
        CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL,
        CalendarContract.Calendars.IS_PRIMARY,
        CalendarContract.Calendars.VISIBLE,
      )
      val out = ArrayList<Map<String, Any?>>()
      ctx.contentResolver.query(CalendarContract.Calendars.CONTENT_URI, cols, null, null, null)?.use { c ->
        while (c.moveToNext()) {
          val access = c.getInt(4)
          out.add(
            mapOf(
              "id" to c.getLong(0).toString(),
              "name" to (c.getString(1) ?: ""),
              "account" to (c.getString(2) ?: ""),
              "color" to if (c.isNull(3)) null else String.format("#%06X", 0xFFFFFF and c.getInt(3)),
              "writable" to (access >= CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR),
              "primary" to (c.getInt(5) == 1),
              "visible" to (c.getInt(6) == 1),
            )
          )
        }
      }
      return out
    }

    fun events(ctx: Context, from: Long, to: Long, calendarIds: Set<String>?): List<Map<String, Any?>> {
      val cols = arrayOf(
        CalendarContract.Instances.EVENT_ID,
        CalendarContract.Instances.BEGIN,
        CalendarContract.Instances.END,
        CalendarContract.Instances.TITLE,
        CalendarContract.Instances.ALL_DAY,
        CalendarContract.Instances.EVENT_LOCATION,
        CalendarContract.Instances.DESCRIPTION,
        CalendarContract.Instances.CALENDAR_ID,
        CalendarContract.Instances.RRULE,
        CalendarContract.Instances.CALENDAR_DISPLAY_NAME,
      )
      val out = ArrayList<Map<String, Any?>>()
      CalendarContract.Instances.query(ctx.contentResolver, cols, from, to)?.use { c ->
        while (c.moveToNext() && out.size < MAX_EVENTS) {
          val cal = c.getLong(7).toString()
          if (calendarIds != null && cal !in calendarIds) continue
          val allDay = c.getInt(4) == 1
          // All-day events are stored at UTC midnight: give the local midnight of that date.
          val start = if (allDay) localMidnight(c.getLong(1)) else c.getLong(1)
          val end = if (allDay) localMidnight(c.getLong(2)) else c.getLong(2)
          out.add(
            mapOf(
              "id" to c.getLong(0).toString(),
              "start" to start.toDouble(),
              "end" to end.toDouble(),
              "title" to (c.getString(3) ?: ""),
              "allDay" to allDay,
              "location" to c.getString(5)?.ifEmpty { null },
              "notes" to c.getString(6)?.ifEmpty { null },
              "calendarId" to cal,
              "calendar" to (c.getString(9) ?: ""),
              "repeats" to !c.getString(8).isNullOrEmpty(),
            )
          )
        }
      }
      return out.sortedBy { it["start"] as Double }
    }

    /** The primary writable calendar, else the first visible writable one. */
    fun defaultCalendar(ctx: Context): Long? {
      val list = calendars(ctx).filter { it["writable"] == true && it["visible"] == true }
      val pick = list.firstOrNull { it["primary"] == true } ?: list.firstOrNull()
      return (pick?.get("id") as? String)?.toLongOrNull()
    }

    private fun num(v: Any?): Long? = (v as? Number)?.toLong()

    fun values(e: Map<String, Any>, insert: Boolean): ContentValues {
      val v = ContentValues()
      val allDay = e["allDay"] as? Boolean
      (e["title"] as? String)?.let { v.put(CalendarContract.Events.TITLE, it) }
      // JS sends "" to clear a field (null and undefined are left out by the facade).
      (e["location"] as? String)?.let { v.put(CalendarContract.Events.EVENT_LOCATION, it) }
      (e["notes"] as? String)?.let { v.put(CalendarContract.Events.DESCRIPTION, it) }
      val start = num(e["start"])
      val end = num(e["end"])
      if (insert) {
        if (start == null) throw CodedException("ERR_CALENDAR_EVENT", "An event needs a start time", null)
        if (v.getAsString(CalendarContract.Events.TITLE) == null) v.put(CalendarContract.Events.TITLE, "")
      }
      if (allDay != null) v.put(CalendarContract.Events.ALL_DAY, if (allDay) 1 else 0)
      // All-day events are stored at UTC midnight (CalendarContract.Events docs).
      val utc = allDay == true
      if (start != null) {
        v.put(CalendarContract.Events.DTSTART, if (utc) utcMidnight(start) else start)
        v.put(CalendarContract.Events.EVENT_TIMEZONE, if (utc) "UTC" else TimeZone.getDefault().id)
      }
      if (end != null) {
        v.put(CalendarContract.Events.DTEND, if (utc) utcMidnight(end) else end)
      } else if (insert && start != null) {
        v.put(CalendarContract.Events.DTEND, if (utc) utcMidnight(start) + DAY else start + HOUR)
      }
      return v
    }

    /** A UTC-midnight time (all-day events) as local midnight of the same date. */
    private fun localMidnight(utc: Long): Long {
      val date = java.time.Instant.ofEpochMilli(utc).atZone(java.time.ZoneOffset.UTC).toLocalDate()
      return date.atStartOfDay(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()
    }

    /** The local date of [t], as midnight UTC. */
    private fun utcMidnight(t: Long): Long {
      val local = java.time.Instant.ofEpochMilli(t).atZone(java.time.ZoneId.systemDefault()).toLocalDate()
      return local.atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli()
    }

    private fun file(ctx: Context, appId: String) = File(ctx.filesDir, "hatch/calendar/$appId.json").apply { parentFile?.mkdirs() }

    @Synchronized
    fun owned(ctx: Context, appId: String, add: Long? = null, remove: Long? = null): Set<Long> {
      val f = file(ctx, appId)
      val set = LinkedHashSet<Long>()
      try {
        if (f.isFile) JSONArray(f.readText()).let { a -> for (i in 0 until a.length()) set.add(a.getLong(i)) }
      } catch (_: Exception) {
      }
      if (add != null || remove != null) {
        add?.let { set.add(it) }
        remove?.let { set.remove(it) }
        f.writeText(JSONArray(set.toList()).toString())
      }
      return set
    }

    fun ownedId(ctx: Context, appId: String, eventId: String): Long {
      val eid = eventId.toLongOrNull()
      if (eid == null || eid !in owned(ctx, appId)) {
        throw CodedException("ERR_CALENDAR_NOT_OWN", "Apps can only change events they added themselves", null)
      }
      return eid
    }

    private const val MAX_EVENTS = 2000
    private const val HOUR = 3_600_000L
    private const val DAY = 86_400_000L
  }
}
