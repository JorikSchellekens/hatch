package dev.hatch.launcher

import android.annotation.SuppressLint
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Resources
import android.graphics.drawable.Drawable
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserFactory

/**
 * Icon packs from the Play Store in the ADW / Nova format (LAUNCHER_FEATURES 3).
 * A pack declares an activity for one of the theme actions below, and maps
 * components to drawable names in res/xml/appfilter.xml (or assets/appfilter.xml):
 *   <item component="ComponentInfo{com.foo/com.foo.Main}" drawable="foo" />
 * iconback / iconmask / iconupon for unmatched apps are P2 and not done.
 */
object IconPacks {
  private val ACTIONS = listOf(
    "org.adw.launcher.THEMES",
    "com.novalauncher.THEME",
    "com.gau.go.launcherex.theme",
    "com.anddoes.launcher.THEME",
  )

  private class Pack(val res: Resources, val pkg: String, val map: Map<String, String>)

  private val packs = HashMap<String, Pack?>()

  fun list(ctx: Context): List<Map<String, Any?>> {
    val pm = ctx.packageManager
    val seen = LinkedHashMap<String, String>()
    for (action in ACTIONS) {
      for (ri in pm.queryIntentActivities(Intent(action), PackageManager.GET_META_DATA)) {
        val pkg = ri.activityInfo.packageName
        if (!seen.containsKey(pkg)) seen[pkg] = ri.loadLabel(pm).toString()
      }
    }
    return seen.map { (pkg, label) -> mapOf("package" to pkg, "label" to label) }
  }

  @Synchronized
  private fun load(ctx: Context, pkg: String): Pack? {
    if (packs.containsKey(pkg)) return packs[pkg]
    val pack = try {
      val res = ctx.packageManager.getResourcesForApplication(pkg)
      Pack(res, pkg, parse(res, pkg))
    } catch (_: Exception) {
      null
    }
    packs[pkg] = pack
    return pack
  }

  fun forget(pkg: String) = synchronized(this) { packs.remove(pkg) }

  @SuppressLint("DiscouragedApi")
  private fun parse(res: Resources, pkg: String): Map<String, String> {
    val out = HashMap<String, String>()
    val parser: XmlPullParser = run {
      val id = res.getIdentifier("appfilter", "xml", pkg)
      if (id != 0) {
        res.getXml(id)
      } else {
        val p = XmlPullParserFactory.newInstance().newPullParser()
        p.setInput(res.assets.open("appfilter.xml"), "UTF-8")
        p
      }
    }
    var ev = parser.eventType
    while (ev != XmlPullParser.END_DOCUMENT) {
      if (ev == XmlPullParser.START_TAG && parser.name == "item") {
        val comp = parser.getAttributeValue(null, "component")
        val drawable = parser.getAttributeValue(null, "drawable")
        if (comp != null && drawable != null) {
          val inner = comp.removePrefix("ComponentInfo{").removeSuffix("}")
          val cn = ComponentName.unflattenFromString(inner)
          if (cn != null) out[cn.flattenToString()] = drawable
        }
      }
      ev = parser.next()
    }
    return out
  }

  fun drawableFor(ctx: Context, pack: String, component: ComponentName): Drawable? {
    val p = load(ctx, pack) ?: return null
    val name = p.map[component.flattenToString()] ?: return null
    return drawableNamed(ctx, pack, name)
  }

  @SuppressLint("DiscouragedApi", "UseCompatLoadingForDrawables")
  fun drawableNamed(ctx: Context, pack: String, name: String): Drawable? {
    val p = load(ctx, pack) ?: return null
    val id = p.res.getIdentifier(name, "drawable", p.pkg)
    if (id == 0) return null
    return try {
      p.res.getDrawable(id, null)
    } catch (_: Exception) {
      null
    }
  }

  /** Every drawable name the pack maps to an app, for the per-app icon picker. */
  fun icons(ctx: Context, pack: String): List<String> = load(ctx, pack)?.map?.values?.distinct()?.sorted() ?: emptyList()
}
