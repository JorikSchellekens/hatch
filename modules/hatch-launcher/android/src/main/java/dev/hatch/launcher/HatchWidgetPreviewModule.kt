package dev.hatch.launcher

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** <HatchWidgetPreview provider user /> for the widget picker (one view per module keeps it simple). */
class HatchWidgetPreviewModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HatchWidgetPreview")
    View(HatchWidgetPreviewView::class) {
      Prop("provider") { view: HatchWidgetPreviewView, p: String? -> view.setProvider(p) }
      Prop("user") { view: HatchWidgetPreviewView, u: Double? -> view.setUser(u) }
    }
  }
}
