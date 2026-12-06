package dev.hatch.personal

import android.Manifest
import android.content.Context
import android.net.Uri
import android.provider.ContactsContract
import android.provider.ContactsContract.CommonDataKinds
import dev.hatch.runtime.Grants
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * hatch.contacts: read only, with the "contacts" grant (per app, native).
 * Names, phone numbers, emails and birthdays. Nothing else (no notes, no
 * addresses, no photos), so an app gets what a habit or birthday app needs.
 */
class HatchContactsModule : Module() {
  private val ctx: Context get() = Access.context(appContext)

  override fun definition() = ModuleDefinition {
    Name("HatchContacts")

    /** Contacts whose name matches `query` (all if empty), sorted by name. */
    AsyncFunction("list") Coroutine { appId: String, query: String?, limit: Int ->
      Access.require(appContext, appId, Grants.CONTACTS)
      Access.requireAndroid(appContext, "ERR_CONTACTS_PERMISSION", "your contacts", Manifest.permission.READ_CONTACTS)
      withContext(Dispatchers.IO) { list(ctx, query?.trim().orEmpty(), limit.coerceIn(1, MAX)) }
    }

    AsyncFunction("get") Coroutine { appId: String, id: String ->
      Access.require(appContext, appId, Grants.CONTACTS)
      Access.requireAndroid(appContext, "ERR_CONTACTS_PERMISSION", "your contacts", Manifest.permission.READ_CONTACTS)
      withContext(Dispatchers.IO) { id.toLongOrNull()?.let { details(ctx, listOf(it)).firstOrNull() } }
    }
  }

  companion object {
    const val MAX = 5000

    fun list(ctx: Context, query: String, limit: Int): List<Map<String, Any?>> {
      val base: Uri = if (query.isEmpty()) ContactsContract.Contacts.CONTENT_URI
      else Uri.withAppendedPath(ContactsContract.Contacts.CONTENT_FILTER_URI, Uri.encode(query))
      val ids = ArrayList<Long>()
      ctx.contentResolver.query(
        base,
        arrayOf(ContactsContract.Contacts._ID),
        null,
        null,
        "${ContactsContract.Contacts.DISPLAY_NAME_PRIMARY} COLLATE LOCALIZED ASC",
      )?.use { c ->
        while (c.moveToNext() && ids.size < limit) ids.add(c.getLong(0))
      }
      return details(ctx, ids)
    }

    /** Contacts with these ids, in this order. */
    fun details(ctx: Context, ids: List<Long>): List<Map<String, Any?>> {
      if (ids.isEmpty()) return emptyList()
      class C(val id: Long) {
        var name = ""
        var starred = false
        val phones = ArrayList<Map<String, Any?>>()
        val emails = ArrayList<Map<String, Any?>>()
        var birthday: String? = null
      }
      val byId = LinkedHashMap<Long, C>()
      ids.forEach { byId[it] = C(it) }
      val res = ctx.resources
      // Batches keep the IN (...) list under SQLite's variable limit.
      for (chunk in ids.chunked(500)) {
        val marks = chunk.joinToString(",") { "?" }
        val args = chunk.map { it.toString() }
        ctx.contentResolver.query(
          ContactsContract.Contacts.CONTENT_URI,
          arrayOf(ContactsContract.Contacts._ID, ContactsContract.Contacts.DISPLAY_NAME_PRIMARY, ContactsContract.Contacts.STARRED),
          "${ContactsContract.Contacts._ID} IN ($marks)",
          args.toTypedArray(),
          null,
        )?.use { c ->
          while (c.moveToNext()) byId[c.getLong(0)]?.let { it.name = c.getString(1) ?: ""; it.starred = c.getInt(2) == 1 }
        }
        ctx.contentResolver.query(
          ContactsContract.Data.CONTENT_URI,
          arrayOf(
            ContactsContract.Data.CONTACT_ID,
            ContactsContract.Data.MIMETYPE,
            ContactsContract.Data.DATA1,
            ContactsContract.Data.DATA2,
            ContactsContract.Data.DATA3,
          ),
          "${ContactsContract.Data.CONTACT_ID} IN ($marks) AND ${ContactsContract.Data.MIMETYPE} IN (?, ?, ?)",
          (args + listOf(CommonDataKinds.Phone.CONTENT_ITEM_TYPE, CommonDataKinds.Email.CONTENT_ITEM_TYPE, CommonDataKinds.Event.CONTENT_ITEM_TYPE)).toTypedArray(),
          null,
        )?.use { c ->
          while (c.moveToNext()) {
            val who = byId[c.getLong(0)] ?: continue
            val value = c.getString(2) ?: continue
            val type = if (c.isNull(3)) 0 else c.getInt(3)
            val label = c.getString(4)
            when (c.getString(1)) {
              CommonDataKinds.Phone.CONTENT_ITEM_TYPE -> who.phones.add(
                mapOf("number" to value, "label" to CommonDataKinds.Phone.getTypeLabel(res, type, label).toString())
              )
              CommonDataKinds.Email.CONTENT_ITEM_TYPE -> who.emails.add(
                mapOf("address" to value, "label" to CommonDataKinds.Email.getTypeLabel(res, type, label).toString())
              )
              CommonDataKinds.Event.CONTENT_ITEM_TYPE ->
                if (type == CommonDataKinds.Event.TYPE_BIRTHDAY) who.birthday = normalizeBirthday(value)
            }
          }
        }
      }
      return byId.values.map {
        mapOf(
          "id" to it.id.toString(),
          "name" to it.name,
          "starred" to it.starred,
          "phones" to it.phones.distinctBy { p -> (p["number"] as String).filter { ch -> ch.isDigit() || ch == '+' } },
          "emails" to it.emails.distinctBy { e -> (e["address"] as String).lowercase() },
          "birthday" to it.birthday,
        )
      }
    }

    /** "1990-04-12" or "--04-12" (no year). Other shapes are passed through. */
    fun normalizeBirthday(raw: String): String {
      val s = raw.trim()
      Regex("^(\\d{4})-(\\d{1,2})-(\\d{1,2})").find(s)?.let { m ->
        val (y, mo, d) = m.destructured
        return "%s-%02d-%02d".format(y, mo.toInt(), d.toInt())
      }
      Regex("^--(\\d{1,2})-(\\d{1,2})").find(s)?.let { m ->
        val (mo, d) = m.destructured
        return "--%02d-%02d".format(mo.toInt(), d.toInt())
      }
      return s
    }
  }
}
