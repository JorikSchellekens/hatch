package dev.hatch.runtime

import android.content.Context

/**
 * Native strings for sharing, receiving and permission asks. Keys and text are
 * from design/COPY.md sections 6 and 9 (the key is in each comment). Entries
 * marked PLACEHOLDER have no COPY.md key yet.
 */
object Copy {
  fun sendTitle(name: String) = "Send $name" // send.title (the share sheet for Share as file)
  const val CLOSE = "Close" // crash.close

  const val RECEIVE_ADD = "Add it" // receive.add
  const val RECEIVE_NO = "No thanks" // receive.no
  fun receiveAdded(name: String) = "$name is on your home screen." // receive.added
  fun receiveFileTitle(name: String) = "Add $name?" // receive.file.title
  const val RECEIVE_FILE_BODY = "Someone sent you this as a file. It starts locked." // receive.file.body
  const val RECEIVE_BAD_FILE = "That file isn't a Hatch app." // PLACEHOLDER
  const val RECEIVE_NO_FILES = "Hatch couldn't save it. Open Hatch, allow Files, then try again." // PLACEHOLDER

  // Share as a link (SPEC 6.5, design/COPY.md "Sharing by link").
  fun linkShareTitle(name: String) = "Share $name" // link.share.title
  fun linkMessage(sender: String?, name: String, link: String) =
    if (sender != null) "$sender shared $name with you: $link" else "Here's $name, an app for Hatch: $link" // link.message, link.message.noSender
  const val LINK_SHARE_FAILED = "That didn't work. Try again, or share it as a file." // link.share.failed
  const val HOME_SCREEN = "a home screen" // link.home
  fun linkTitle(sender: String?, name: String?): String = "${sender ?: "Someone"} shared ${name ?: "an app"}" // link.title, link.title.unknown
  const val LINK_BODY = "Try it first, then keep it if you like it. It's your own copy: nothing of theirs is in it, and it asks before it uses anything on your phone." // link.body
  const val LINK_TRY = "Try it" // link.try
  fun trying(name: String) = "Trying $name" // link.trying
  const val TRYING_KEEP = "Keep it" // link.keep
  fun linkSays(sender: String) = "The link says it's from $sender. Hatch can't check that." // link.says
  const val LINK_STOPPED = "They stopped sharing this app." // link.stopped
  fun linksTitle(name: String) = "Shared link for $name" // links.title
  fun linksBody(since: String, name: String) = "Shared since $since. Anyone with the link can add $name and gets your changes. Stop sharing: nobody new can add it, and people who have it keep their copy without updates." // links.body
  const val LINKS_STOP = "Stop sharing" // links.stop
  const val LINKS_STOPPED = "Stopped. People who added it keep their copy." // links.stopped
  const val LINK_NO = "Not now" // link.no
  fun linkGetting(name: String?) = "Getting ${name ?: "the app"}…" // link.getting
  fun linkConnecting(sender: String?) = if (sender != null) "Reaching $sender's phone…" else "Reaching their phone…" // link.connecting
  fun linkProgress(percent: Int, bytes: Long) = "$percent% of ${sizeText(bytes)}" // link.progress
  fun linkAwayTitle(sender: String?) = if (sender != null) "$sender's phone isn't reachable right now" else "Their phone isn't reachable right now" // link.away.title
  const val LINK_AWAY_BODY = "Ask them to open Hatch, or to send the app as a file." // link.away.body
  const val LINK_BAD = "That isn't a Hatch link, or it's damaged." // link.bad
  const val LINK_NOT_AN_APP = "That link didn't bring a Hatch app." // link.notAnApp
  const val LINK_UNAVAILABLE = "This version of Hatch can't open links yet. Update Hatch first." // link.unavailable
  private fun sizeText(bytes: Long): String = when {
    bytes >= 1024 * 1024 -> String.format(java.util.Locale.ROOT, "%.1f MB", bytes / (1024.0 * 1024.0))
    else -> "${(bytes + 1023) / 1024} KB"
  }

  // A shared home screen (SPEC 6.5): never switched silently.
  fun receiveHomeTitle(sender: String) = "$sender sent you their home screen. Try it?" // receive.home.title
  const val RECEIVE_HOME_FILE_TITLE = "Try this home screen?" // receive.home.file.title
  const val RECEIVE_HOME_BODY = "It becomes your home screen, so it can open your apps like your own home screen does. Your apps and data stay. Go back any time from Changes." // receive.home.body
  const val RECEIVE_HOME_LOOK_BODY = "Hatch can't check who sent this, so you get only how it looks: icons, colours, the bar. Nothing in it runs. Go back any time from Changes." // receive.home.body.look
  const val RECEIVE_HOME_TRY = "Try it" // receive.home.try
  const val RECEIVE_HOME_THEIR_LAYOUT = "Use their layout too" // receive.home.theirLayout
  const val RECEIVE_HOME_NO = "Not now" // receive.home.no
  const val RECEIVE_HOME_TRYING = "Switching to the new home screen…" // receive.home.trying

  fun askTitle(name: String, thing: String) = "$name wants to use $thing. Allow?" // ask.title
  /** The ask's title for [capability]: its own sentence where "wants to use ..." reads badly, else ask.title. */
  fun askTitleFor(ctx: Context, name: String, capability: String): String = when (capability) {
    Grants.SHARE_LINKS -> "$name wants to share your apps as links. Allow?" // ask.title.shareLinks
    Grants.CLIPBOARD -> "$name wants to read what you copied. Allow?" // ask.title.clipboard
    else -> askTitle(name, thing(ctx, capability))
  }
  const val ASK_ONCE = "Allow once" // ask.once
  const val ASK_ALWAYS = "Always" // ask.always
  const val ASK_NO = "No" // ask.no
  fun askNever(name: String) = "$name asked for something Hatch never allows for apps from other people." // ask.never

  fun unlockTitle(name: String) = "Make $name yours to change it?" // unlock.title
  fun unlockBody(sender: String) = (if (sender.isEmpty()) "It came from someone else" else "It came from $sender") +
    ", so it's locked. Your own copy keeps what's in it, stops getting their changes, and can use everything your own apps can." // unlock.body, unlock.body.noSender
  const val UNLOCK_YES = "Make it mine" // unlock.yes
  const val UNLOCK_NO = "Not now" // unlock.no
  const val RECEIVED_BAR = "Change it" // received.bar

  const val BG_TITLE = "Running in the background" // notify.background.title
  const val BG_STOP = "Stop" // notify.background.stop
  const val BG_CHANNEL = "Apps running in the background" // PLACEHOLDER (Android channel name)

  /** ask.thing.collection: another app's collection in the data store (SPEC 6.7). */
  fun collectionThing(owner: String) = "your $owner data"

  /** ask.thing.* for each capability. */
  fun thing(ctx: Context, capability: String): String = when {
    capability == Grants.BLE -> "Bluetooth"
    capability == Grants.NEARBY -> "nearby phones"
    capability == Grants.WIFI_DIRECT -> "direct Wi-Fi to other phones"
    capability == Grants.NET -> "your Wi-Fi network"
    capability == Grants.FILES -> "your files"
    capability == Grants.LOCATION -> "your location"
    capability == Grants.CAMERA -> "the camera"
    capability == Grants.MIC -> "the microphone"
    capability == Grants.CONTACTS -> "your contacts"
    capability == Grants.CALENDAR -> "your calendar"
    capability == Grants.OPEN_APPS || capability == Grants.START_INTENT -> "your other apps"
    capability == Grants.ASK -> "Claude, to change itself"
    capability == Grants.DATA -> "the data your apps keep"
    capability == Grants.HEALTH -> "your steps, sleep, heart rate and workouts" // ask.thing.health
    capability.startsWith(Grants.HEALTH_PREFIX) -> "your ${healthWords(capability)}" // ask.thing.healthKinds
    capability == Grants.CALENDAR_WRITE -> "your calendar to add events" // ask.thing.calendarWrite
    capability == Grants.PHOTOS -> "photos you pick" // ask.thing.photos
    capability.startsWith(Grants.NOTIFICATIONS_PREFIX) -> "notifications from ${source(ctx, capability)}" // ask.thing.notifications
    capability == Grants.AUTO -> "running things in the background" // ask.thing.auto
    capability == Grants.AUTO_PHONE -> "your sound, Do Not Disturb and torch" // ask.thing.autoPhone
    capability == Grants.AUTO_PLACE -> "when you arrive or leave places" // ask.thing.autoPlace
    capability == Grants.AUTO_APPS -> "which apps you open" // ask.thing.autoApps
    capability == Grants.AUTO_MEDIA -> "your new screenshots and photos" // ask.thing.autoMedia
    capability == Grants.AUTO_NEARBY -> "when you're near a kind of place" // ask.thing.autoNearby
    capability == Grants.NOTIFICATION_LOG -> "your notifications from the last day" // ask.thing.notificationLog
    capability == Grants.AUTO_CLAUDE -> "Claude, in the background" // ask.thing.autoClaude
    capability == Grants.AUTO_MANAGE -> "all your automations" // ask.thing.autoManage
    capability == Grants.SHARE_LINKS -> "links to your apps" // ask.thing.shareLinks
    capability == Grants.CLIPBOARD -> "what you copied" // ask.thing.clipboard
    else -> capability
  }

  /** ask.row.*: the permission as an onboarding-style row, name and reason. Personal data only. */
  fun row(ctx: Context, capability: String): Pair<String, String>? = when {
    capability == Grants.HEALTH -> "Health Connect" to "Steps, sleep, heart rate and workouts. It can only read them."
    capability.startsWith(Grants.HEALTH_PREFIX) ->
      "Health Connect" to "${healthWords(capability).replaceFirstChar { it.uppercase() }}. It can only read ${healthPronoun(capability)}." // ask.row.healthKinds
    capability == Grants.CALENDAR -> "Calendar" to "Your events. It can only read them."
    capability == Grants.CALENDAR_WRITE -> "Calendar" to "Add events, and change the ones it added."
    capability == Grants.CONTACTS -> "Contacts" to "Names, numbers, emails and birthdays. It can only read them."
    capability == Grants.PHOTOS -> "Photos" to "Only the ones you pick."
    capability.startsWith(Grants.NOTIFICATIONS_PREFIX) -> "Notifications from ${source(ctx, capability)}" to "What they say, as they arrive."
    capability == Grants.AUTO_PLACE -> "Places" to "When you arrive or leave a place you saved." // ask.row.autoPlace
    capability == Grants.AUTO_APPS -> "Apps you open" to "When you open an app from home." // ask.row.autoApps
    capability == Grants.AUTO_NEARBY -> "Places near you" to "When you're near a kind of place, like a pharmacy. Hatch looks up your rough area on OpenStreetMap." // ask.row.autoNearby
    capability == Grants.AUTO_MEDIA -> "New screenshots and photos" to "Each new one, as you take it. Older pictures stay private." // ask.row.autoMedia
    capability == Grants.NOTIFICATION_LOG -> "Your notifications" to "What every app told you in the last day, read by Claude when this runs. Kept on this phone." // ask.row.notificationLog
    capability == Grants.AUTO_CLAUDE -> "Claude in the background" to "Change your apps on its own, up to 3 times a day. You can undo it." // ask.row.autoClaude
    capability == Grants.AUTO_MANAGE -> "Your automations" to "See every app's automations, turn them on or off, and run them." // ask.row.autoManage
    capability == Grants.SHARE_LINKS -> "Share your apps" to "Make a link to any of your apps. Anyone with the link can add the app and gets your changes." // ask.row.shareLinks
    capability == Grants.CLIPBOARD -> "What you copied" to "The text, link or picture you last copied, when the app asks." // ask.row.clipboard
    else -> null
  }

  /** Material Icons glyph for the row's tile (same meaning as the onboarding glyphs). */
  fun glyph(capability: String): String = when {
    capability == Grants.HEALTH || capability.startsWith(Grants.HEALTH_PREFIX) -> "monitor_heart"
    capability == Grants.CALENDAR -> "event"
    capability == Grants.CALENDAR_WRITE -> "edit_calendar"
    capability == Grants.CONTACTS -> "contacts"
    capability == Grants.PHOTOS -> "photo_library"
    capability.startsWith(Grants.NOTIFICATIONS_PREFIX) -> "notifications"
    capability == Grants.AUTO_PLACE -> "location_on"
    capability == Grants.AUTO_APPS -> "apps"
    capability == Grants.AUTO_MEDIA -> "screenshot"
    capability == Grants.AUTO_NEARBY -> "near_me"
    capability == Grants.NOTIFICATION_LOG -> "notifications_active"
    capability == Grants.AUTO_CLAUDE -> "auto_awesome"
    capability == Grants.AUTO_MANAGE -> "bolt"
    capability == Grants.SHARE_LINKS -> "share"
    capability == Grants.CLIPBOARD -> "content_paste"
    else -> "lock"
  }

  fun grantsTitle(name: String) = "What $name can use" // grants.title
  fun grantsEmpty(name: String) = "$name hasn't asked for anything yet." // grants.empty
  fun grantsRetry(ctx: Context, capability: String) = "${grantLabel(ctx, capability)} (ask again)" // grants.retry
  const val GRANTS_DONE = "Done" // grants.done

  /** One line per allowed thing in the Permissions list (grants.title). */
  fun grantLabel(ctx: Context, capability: String): String = when {
    capability == Grants.CALENDAR_WRITE -> "Calendar: add events"
    Grants.isHealthKind(capability) -> "Health Connect: ${healthWords(capability)}" // grants.healthKind
    else -> row(ctx, capability)?.first ?: thing(ctx, capability).replaceFirstChar { it.uppercase() }
  }

  /** ask.health.*: one word per Health Connect kind. */
  private fun healthWord(kind: String) = when (kind) {
    "steps" -> "steps"
    "sleep" -> "sleep"
    "heartRate" -> "heart rate"
    "exercise" -> "workouts"
    else -> kind
  }

  /** "health:steps,sleep" -> "steps and sleep"; three or more: "steps, sleep and workouts". */
  fun healthWords(capability: String): String {
    val words = capability.removePrefix(Grants.HEALTH_PREFIX).split(",").filter { it.isNotEmpty() }.map { healthWord(it) }
    return when (words.size) {
      0 -> "health data"
      1 -> words[0]
      else -> words.dropLast(1).joinToString(", ") + " and " + words.last()
    }
  }

  /** "it" for "sleep" or "heart rate" alone, "them" otherwise (steps, workouts, lists). */
  private fun healthPronoun(capability: String): String {
    val kinds = capability.removePrefix(Grants.HEALTH_PREFIX).split(",")
    return if (kinds.size == 1 && (kinds[0] == "sleep" || kinds[0] == "heartRate")) "it" else "them"
  }

  /** The other app's name in "notifications:<package>". */
  fun source(ctx: Context, capability: String): String {
    val pkg = capability.removePrefix(Grants.NOTIFICATIONS_PREFIX)
    return try {
      val pm = ctx.packageManager
      pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
    } catch (_: Exception) {
      pkg
    }
  }

  // ---- groups (design/COPY.md "Groups") ----
  fun joinTitle(sender: String?, group: String?): String {
    val g = group ?: "a group"
    return if (sender != null) "$sender invited you to $g" else "You're invited to $g" // group.join.title
  }
  fun joinBody(app: String?, look: Boolean) =
    (if (look) "You can look at what's in it, not change it." else "You can see and change what's in it, together.") + " You get ${app ?: "the app"} with it, which asks before it uses anything on your phone." // group.join.body, group.join.body.look
  const val JOIN_NAME_ASK = "What should your friends see?" // group.join.nameAsk
  const val JOIN_NAME_HINT = "Your name" // group.join.nameHint
  const val JOIN_YES = "Join" // group.join.yes
  const val JOIN_NO = "Not now" // group.join.no
  fun joining(group: String?) = "Joining ${group ?: "the group"}…" // group.join.joining
  const val JOIN_CONNECTING = "Finding the group…" // group.join.connecting
  const val JOIN_WAITING = "Waiting for a phone from the group to answer…" // group.join.waiting
  const val JOIN_GETTING_APP = "Getting the app from the group…" // group.join.gettingApp
  fun joined(group: String) = "You're in ${group.ifEmpty { "the group" }} ✓" // group.join.joined
  const val JOIN_NOBODY_TITLE = "Nobody from the group answered yet" // group.join.nobody.title
  const val JOIN_NOBODY_BODY = "Hatch keeps asking and tells you when you're in. It works as soon as someone in the group has Hatch open." // group.join.nobody.body
  const val JOIN_NOBODY_ASK = "Hatch keeps asking and can tell you when you're in. It works as soon as someone in the group has Hatch open." // group.join.nobody.ask
  fun joinNobodyQuiet(app: String?) = "Hatch keeps asking. Once you're in, ${app ?: "the app"} is on your home screen. It works as soon as someone in the group has Hatch open." // group.join.nobody.quiet
  const val JOIN_FAILED_TITLE = "That didn't work" // group.join.failed.title
  const val JOIN_FAILED_BODY = "Nothing changed on your phone. Try again in a moment." // group.join.failed.body
  const val JOIN_RETRY = "Try again" // group.join.retry
  const val JOIN_LATER = "Later" // group.join.later
  const val JOINED_LATER_BODY = "Tap to open it." // group.join.later.body
  const val GROUP_CHANNEL = "Group apps" // PLACEHOLDER: notification channel name
  fun groupUpdateTitle(sender: String?, app: String) = "${sender ?: "Someone"} changed $app" // group.update.title
  const val GROUP_UPDATE_BODY = "Your copy is up to date. Undo puts the old one back on this phone." // group.update.body
  const val GROUP_UPDATE_UNDO = "Undo" // group.update.undo

  // Share to a Hatch app (SPEC 6.6, intents).
  const val SHARE_TO_NONE = "None of your apps takes this yet." // PLACEHOLDER
  const val SHARE_TO_PICK = "Send to" // PLACEHOLDER
  const val SHARE_TO_FAILED = "That didn't work. Try again." // PLACEHOLDER
}
