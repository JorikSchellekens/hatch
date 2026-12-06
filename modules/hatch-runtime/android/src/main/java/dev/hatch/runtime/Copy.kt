package dev.hatch.runtime

/**
 * Native strings for sharing, receiving and permission asks. Keys and text are
 * from design/COPY.md sections 6 and 9 (the key is in each comment). Entries
 * marked PLACEHOLDER have no COPY.md key yet.
 */
object Copy {
  fun sendTitle(name: String) = "Send $name" // send.title
  const val SEND_BODY = "Open Hatch on the other phone and keep it close." // send.body
  const val SEND_LOOKING = "Looking for phones nearby…" // send.looking
  const val SEND_NONE = "No phones found yet. Is Hatch open on the other phone?" // send.none
  fun sendSending(phone: String) = "Sending to $phone…" // send.sending
  fun sendSent(phone: String) = "Sent to $phone ✓" // send.sent
  const val SEND_FAILED = "That didn't send. Bring the phones closer and try again." // send.failed
  const val SEND_RETRY = "Try again" // send.retry
  const val CANCEL = "Cancel" // PLACEHOLDER (dismisses the send sheet)
  const val CLOSE = "Close" // crash.close

  fun receiveTitle(sender: String, name: String) = "$sender sent you $name. Add it?" // receive.title
  const val RECEIVE_BODY = "It starts locked, and asks before it uses anything on your phone." // receive.body
  const val RECEIVE_ADD = "Add it" // receive.add
  const val RECEIVE_NO = "No thanks" // receive.no
  fun receiveAdded(name: String) = "$name is on your home screen." // receive.added
  fun receiveFileTitle(name: String) = "Add $name?" // receive.file.title
  const val RECEIVE_FILE_BODY = "Someone sent you this as a file. It starts locked." // receive.file.body
  const val RECEIVE_BAD_FILE = "That file isn't a Hatch app." // PLACEHOLDER
  const val RECEIVE_NO_FILES = "Hatch couldn't save it. Open Hatch, allow Files, then try again." // PLACEHOLDER

  fun askTitle(name: String, thing: String) = "$name wants to use $thing. Allow?" // ask.title
  const val ASK_ONCE = "Allow once" // ask.once
  const val ASK_ALWAYS = "Always" // ask.always
  const val ASK_NO = "No" // ask.no
  fun askNever(name: String) = "$name asked for something Hatch never allows for apps from other people." // ask.never

  fun unlockTitle(name: String, sender: String) = "$name came from $sender, so it's locked. Unlock it?" // unlock.title
  const val UNLOCK_BODY = "Unlocked apps can use everything your own apps can." // unlock.body
  const val UNLOCK_YES = "Unlock" // unlock.yes
  const val UNLOCK_NO = "Keep locked" // unlock.no

  const val BG_TITLE = "Running in the background" // notify.background.title
  const val BG_STOP = "Stop" // notify.background.stop
  const val BG_CHANNEL = "Apps running in the background" // PLACEHOLDER (Android channel name)

  /** ask.thing.collection: another app's collection in the data store (SPEC 6.7). */
  fun collectionThing(owner: String) = "your $owner data"

  /** ask.thing.* for each capability. */
  fun thing(capability: String): String = when (capability) {
    Grants.BLE -> "Bluetooth"
    Grants.NEARBY -> "nearby phones"
    Grants.WIFI_DIRECT -> "direct Wi-Fi to other phones"
    Grants.NET -> "your Wi-Fi network"
    Grants.FILES -> "your files"
    Grants.LOCATION -> "your location"
    Grants.CAMERA -> "the camera"
    Grants.MIC -> "the microphone"
    Grants.CONTACTS -> "your contacts"
    Grants.CALENDAR -> "your calendar"
    Grants.OPEN_APPS, Grants.START_INTENT -> "your other apps"
    Grants.ASK -> "Claude, to change itself"
    Grants.DATA -> "the data your apps keep"
    else -> capability
  }
}
