package dev.hatch.launcher

import java.io.File
import java.io.InputStream
import java.util.zip.ZipFile

/**
 * Apps Hatch refuses to copy (review fix 6). A copy is for the person who owns
 * the phone, but some apps don't allow it, so Hatch refuses:
 * - apps that ask Google Play whether they were installed from it
 *   (com.android.vending.CHECK_LICENSE), or ship the licence, Play Integrity,
 *   SafetyNet or Play's automatic protection (PairIP) classes;
 * - banking, payment, wallet and trading apps, by package name.
 * Pure JVM code: unit tested in CopyGuardTest.
 */
internal object CopyGuard {
  const val LICENSE_PERMISSION = "com.android.vending.CHECK_LICENSE"
  const val CHECKS_COPIES = "This app checks whether it's a copy, so Hatch won't copy it."
  const val MONEY = "Hatch doesn't copy banking or payment apps."

  /** Type descriptors as they appear in a dex string table. */
  val CHECK_CLASSES = listOf(
    "Lcom/google/android/vending/licensing/", // Play Licensing (LVL)
    "Lcom/android/vending/licensing/", // older LVL copies
    "Lcom/google/android/play/core/integrity/", // Play Integrity API
    "Lcom/google/android/play/integrity/",
    "Lcom/google/android/gms/safetynet/", // SafetyNet Attestation
    "Lcom/pairip/", // Play's automatic integrity protection
  )

  private val MONEY_PATTERNS = listOf(
    "bank", "banco", "banque", "paypal", "venmo", "revolut", "monzo", "starling", "transferwise", "klarna",
    "afterpay", "clearpay", "squareup.cash", "cashapp", "zelle", "coinbase", "binance", "kraken", "metamask",
    "bitcoin", "wallet", "samsung.android.spay", "paytm", "phonepe", "alipay", "nbu.paisa", "mobilepay",
    "swish", "twint", "bunq", "n26", "com.chase", "wellsfargo", "wf.wellsfargomobile", "barclays", "hsbc", "santander",
    "lloyds", "natwest", "halifax", "nationwide", "capitalone", "americanexpress", "amex", "citi.", "usaa",
    "schwab", "fidelity", "vanguard", "robinhood", "etrade", "trading212", "etoro", "degiro", "plus500",
    "skrill", "neteller", "paysafe", "wise.", ".payments", ".pay.", "payment", "fintech", "finance.",
  )

  fun isMoneyApp(pkg: String): Boolean {
    val p = "$pkg.".lowercase()
    return MONEY_PATTERNS.any { p.contains(it) }
  }

  /** Why Hatch won't copy this app, or null when it may. */
  fun refusal(pkg: String, permissions: Collection<String>, apks: List<File>): String? {
    if (isMoneyApp(pkg)) return MONEY
    if (LICENSE_PERMISSION in permissions) return CHECKS_COPIES
    for (apk in apks) if (checksCopies(apk) != null) return CHECKS_COPIES
    return null
  }

  /** The first check class found in any dex of the APK, or null. */
  fun checksCopies(apk: File): String? {
    ZipFile(apk).use { zip ->
      val entries = zip.entries()
      while (entries.hasMoreElements()) {
        val e = entries.nextElement()
        if (e.isDirectory || !e.name.endsWith(".dex")) continue
        zip.getInputStream(e).use { input -> find(input, CHECK_CLASSES)?.let { return it } }
      }
    }
    return null
  }

  /** Streams [input] once and returns the first of [needles] it contains. */
  fun find(input: InputStream, needles: List<String>): String? {
    val bytes = needles.map { it.toByteArray(Charsets.UTF_8) }
    val keep = bytes.maxOf { it.size } - 1
    val buf = ByteArray(1 shl 16)
    var carry = ByteArray(0)
    while (true) {
      val n = input.read(buf)
      if (n < 0) return null
      val window = ByteArray(carry.size + n)
      System.arraycopy(carry, 0, window, 0, carry.size)
      System.arraycopy(buf, 0, window, carry.size, n)
      for ((i, needle) in bytes.withIndex()) if (indexOf(window, needle) >= 0) return needles[i]
      carry = if (window.size > keep) window.copyOfRange(window.size - keep, window.size) else window
    }
  }

  private fun indexOf(hay: ByteArray, needle: ByteArray): Int {
    if (needle.isEmpty() || hay.size < needle.size) return -1
    val first = needle[0]
    outer@ for (i in 0..hay.size - needle.size) {
      if (hay[i] != first) continue
      for (j in 1 until needle.size) if (hay[i + j] != needle[j]) continue@outer
      return i
    }
    return -1
  }
}
