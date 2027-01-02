package dev.hatch.launcher

import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** <HatchHomeLayer ref>: ref.capture(scale) (one view per module keeps it simple). */
class HatchHomeLayerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HatchHomeLayer")
    View(HomeLayerView::class) {
      Events("onQuiet")
      AsyncFunction("capture") Coroutine { view: HomeLayerView, scale: Float ->
        val shot = withContext(Dispatchers.Main) { view.shoot(scale) }
        withContext(Dispatchers.Default) { shot?.let { b -> Wallpaper.pixelsOf(b).also { b.recycle() } } }
      }
    }
  }
}
