package dev.hatch.voice

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.Log
import java.io.FileDescriptor
import kotlin.math.log10
import kotlin.math.sqrt

/**
 * One microphone capture for a whole hold (SPEC 4.0). The recognizer does not
 * open the mic itself: each recognizer session reads this audio from a pipe
 * (RecognizerIntent.EXTRA_AUDIO_SOURCE, Android 13+). When a session ends at a
 * pause, the audio that comes in before the next session starts waits in
 * `pending` and goes into the next pipe first, so a restart loses nothing.
 *
 * Audio lives in memory only and is dropped when the hold ends. Nothing is
 * written to disk; only byte counts are kept (for the logcat counters).
 *
 * Threads: one capture thread reads the mic and writes to the pipe without
 * blocking. Everything shared is guarded by `lock`.
 */
internal class AudioFeed(private val onLevel: (Double) -> Unit) {
  private val lock = Object()
  private var record: AudioRecord? = null
  private var thread: Thread? = null
  @Volatile private var running = false
  @Volatile private var capturing = false

  /** Captured audio not yet in a pipe. The head chunk may be partly written (headOffset). */
  private val pending = ArrayDeque<ByteArray>()
  private var headOffset = 0
  private var pendingBytes = 0L
  private var out: FileDescriptor? = null
  private var eofWanted = false
  private var lastLevelAt = 0L

  /** The last REPLAY_MAX_MS of audio written to a pipe, for replay into the next session. */
  private val recent = ByteArray(REPLAY_MAX_MS * BYTES_PER_MS)
  private var recentLen = 0
  private var recentEnd = 0

  // Counters for this hold (bytes).
  var capturedBytes = 0L
    private set
  var fedBytes = 0L
    private set
  var droppedBytes = 0L
    private set
  var replayedBytes = 0L
    private set

  /** Bytes fed since the current pipe was opened (is the recognizer reading?). */
  fun fedSincePipe(): Long = synchronized(lock) { fedBytes - fedAtPipe }
  private var fedAtPipe = 0L

  /** Starts the mic. False when it cannot (busy, no permission, no such source). */
  @SuppressLint("MissingPermission")
  fun start(): Boolean {
    val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    if (min <= 0) return false
    val r = try {
      AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, CHUNK * 8))
    } catch (e: Exception) {
      Log.w(TAG, "mic: could not open", e)
      return false
    }
    if (r.state != AudioRecord.STATE_INITIALIZED) {
      r.release()
      return false
    }
    try {
      r.startRecording()
    } catch (e: Exception) {
      Log.w(TAG, "mic: could not start", e)
      r.release()
      return false
    }
    if (r.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
      r.release()
      return false
    }
    record = r
    running = true
    capturing = true
    thread = Thread({ loop(r) }, "HatchVoiceFeed").also { it.start() }
    return true
  }

  /**
   * A new recognizer session: returns the pipe's read end to hand to the
   * recognizer (the caller closes it after startListening). The last
   * `replayMs` written to the previous pipe go in first, in case the old
   * session closed before reading them.
   */
  fun newPipe(replayMs: Int): ParcelFileDescriptor? {
    val fds = try {
      ParcelFileDescriptor.createPipe()
    } catch (e: Exception) {
      Log.w(TAG, "pipe failed", e)
      return null
    }
    val read = fds[0]
    val write = fds[1]
    val fd = write.fileDescriptor
    try {
      Os.fcntlInt(fd, OsConstants.F_SETFL, OsConstants.O_NONBLOCK)
    } catch (e: ErrnoException) {
      Log.w(TAG, "pipe: no non-blocking mode", e)
      read.close()
      write.close()
      return null
    }
    // A small pipe bounds what can be lost unread when a session closes (best effort).
    try {
      Os.fcntlInt(fd, F_SETPIPE_SZ, PIPE_BYTES)
    } catch (_: ErrnoException) {
    }
    synchronized(lock) {
      closeOutLocked()
      // Keep the write end's ParcelFileDescriptor alive with the fd.
      outPfd = write
      out = fd
      fedAtPipe = fedBytes
      val replay = minOf(recentLen, maxOf(0, replayMs) * BYTES_PER_MS)
      if (replay > 0) {
        val chunk = ByteArray(replay)
        var src = (recentEnd - replay + recent.size) % recent.size
        for (i in 0 until replay) {
          chunk[i] = recent[src]
          src = (src + 1) % recent.size
        }
        // Before anything already pending: it is older audio.
        if (headOffset > 0) {
          val head = pending.removeFirst()
          pending.addFirst(head.copyOfRange(headOffset, head.size))
          headOffset = 0
        }
        pending.addFirst(chunk)
        pendingBytes += replay
        replayedBytes += replay
      }
      recentLen = 0
      drainLocked()
    }
    return read
  }

  private var outPfd: ParcelFileDescriptor? = null

  /** The session ended: its pipe closes; audio waits in `pending` for the next one. */
  fun detach() = synchronized(lock) { closeOutLocked() }

  /** Release: no more mic audio; what is pending still goes into the pipe, then end of stream. */
  fun finishInput() {
    capturing = false
    synchronized(lock) {
      eofWanted = true
      drainLocked()
      if (pending.isEmpty()) closeOutLocked()
    }
  }

  /** Audio waiting for a session, in ms. */
  fun pendingMs(): Long = synchronized(lock) { pendingBytes / BYTES_PER_MS }

  /** Drops everything: the mic, the pipe and all audio. */
  fun release() {
    running = false
    capturing = false
    try {
      record?.stop()
    } catch (_: Exception) {
    }
    // Let the capture thread leave read() before the recorder is freed.
    thread?.interrupt()
    try {
      thread?.join(300)
    } catch (_: InterruptedException) {
    }
    thread = null
    try {
      record?.release()
    } catch (_: Exception) {
    }
    record = null
    synchronized(lock) {
      closeOutLocked()
      pending.clear()
      pendingBytes = 0
      headOffset = 0
      recentLen = 0
      recent.fill(0)
    }
  }

  private fun loop(r: AudioRecord) {
    val buf = ByteArray(CHUNK)
    while (running) {
      if (capturing) {
        val n = try {
          r.read(buf, 0, buf.size)
        } catch (_: Exception) {
          -1
        }
        if (n > 0) {
          level(buf, n)
          synchronized(lock) {
            pending.addLast(buf.copyOf(n))
            pendingBytes += n
            capturedBytes += n
            while (pendingBytes > MAX_PENDING_MS * BYTES_PER_MS && pending.size > 1) {
              val first = pending.removeFirst()
              val lost = first.size - headOffset
              headOffset = 0
              pendingBytes -= lost
              droppedBytes += lost
            }
            drainLocked()
          }
        } else if (n < 0) {
          // The mic went away (another app took it). What was captured still goes out.
          capturing = false
          Log.w(TAG, "mic read ended ($n)")
        }
      } else {
        try {
          Thread.sleep(10)
        } catch (_: InterruptedException) {
          return
        }
        synchronized(lock) {
          drainLocked()
          if (eofWanted && pending.isEmpty()) closeOutLocked()
        }
      }
    }
  }

  /** Writes pending audio into the pipe without blocking. Holds `lock`. */
  private fun drainLocked() {
    val fd = out ?: return
    while (pending.isNotEmpty()) {
      val head = pending.first()
      val len = head.size - headOffset
      val n = try {
        Os.write(fd, head, headOffset, len)
      } catch (e: ErrnoException) {
        if (e.errno != OsConstants.EAGAIN) closeOutLocked() // EPIPE: the session is gone
        return
      } catch (_: Exception) {
        closeOutLocked()
        return
      }
      if (n <= 0) return
      remember(head, headOffset, n)
      fedBytes += n
      pendingBytes -= n
      if (n < len) {
        headOffset += n
        return
      }
      pending.removeFirst()
      headOffset = 0
    }
  }

  private fun remember(b: ByteArray, off: Int, n: Int) {
    for (i in 0 until n) {
      recent[recentEnd] = b[off + i]
      recentEnd = (recentEnd + 1) % recent.size
    }
    recentLen = minOf(recent.size, recentLen + n)
  }

  private fun closeOutLocked() {
    out = null
    try {
      outPfd?.close()
    } catch (_: Exception) {
    }
    outPfd = null
  }

  private fun level(b: ByteArray, n: Int) {
    val now = android.os.SystemClock.uptimeMillis()
    if (now - lastLevelAt < LEVEL_EVERY_MS) return
    lastLevelAt = now
    var sum = 0.0
    var i = 0
    while (i + 1 < n) {
      val s = ((b[i + 1].toInt() shl 8) or (b[i].toInt() and 0xff)).toShort().toDouble()
      sum += s * s
      i += 2
    }
    val samples = n / 2
    if (samples == 0) return
    val rms = sqrt(sum / samples)
    val dbfs = if (rms < 1.0) -90.0 else 20.0 * log10(rms / 32768.0)
    onLevel(dbfs)
  }

  companion object {
    private const val TAG = "HatchVoice"
    const val RATE = 16000
    /** 16 kHz, mono, 16 bit. */
    const val BYTES_PER_MS = 32
    /** 20 ms per read. */
    private const val CHUNK = 20 * BYTES_PER_MS
    private const val LEVEL_EVERY_MS = 33L
    /** Linux F_SETPIPE_SZ (not in OsConstants). */
    private const val F_SETPIPE_SZ = 1031
    /** One page: about 128 ms of audio. */
    const val PIPE_BYTES = 4096
    const val REPLAY_MAX_MS = 1000
    /** Audio waits at most this long for a session; older audio is dropped (and counted). */
    private const val MAX_PENDING_MS = 30_000L
  }
}
