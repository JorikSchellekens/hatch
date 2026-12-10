package dev.hatch.copyhook;

import android.app.Activity;
import android.app.Application;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;

/**
 * Hatch puts this provider into every app copy it builds (ApkCopyHook.kt). It
 * adds a small "Ask Hatch" tab to the right edge of each screen of the copy.
 * Dragging moves it up or down; a tap opens Hatch to change the copy. It needs
 * no permissions, stores only the tab's position, and Claude can't edit it:
 * Hatch puts it back at every build.
 */
public final class AskHatchProvider extends ContentProvider {
  static final String ACTION = "dev.hatch.action.EDIT_COPY";
  static final String EXTRA_PACKAGE = "dev.hatch.extra.PACKAGE";
  static final String HATCH = "dev.hatch";
  static final String TAG = "dev.hatch.copyhook.tab";

  @Override
  public boolean onCreate() {
    Context context = getContext();
    if (context == null) return true;
    Context app = context.getApplicationContext();
    if (app instanceof Application) ((Application) app).registerActivityLifecycleCallbacks(new Tabs());
    return true;
  }

  static final class Tabs implements Application.ActivityLifecycleCallbacks {
    @Override public void onActivityResumed(Activity activity) {
      try {
        addTab(activity);
      } catch (RuntimeException ignored) {
        // The copy keeps working without the tab.
      }
    }
    @Override public void onActivityCreated(Activity activity, Bundle state) {}
    @Override public void onActivityStarted(Activity activity) {}
    @Override public void onActivityPaused(Activity activity) {}
    @Override public void onActivityStopped(Activity activity) {}
    @Override public void onActivitySaveInstanceState(Activity activity, Bundle state) {}
    @Override public void onActivityDestroyed(Activity activity) {}
  }

  static void addTab(final Activity activity) {
    if (activity.isFinishing() || activity.getWindow() == null) return;
    View decor = activity.getWindow().getDecorView();
    if (!(decor instanceof FrameLayout)) return;
    final FrameLayout root = (FrameLayout) decor;
    if (root.findViewWithTag(TAG) != null) return;
    final float dp = activity.getResources().getDisplayMetrics().density;
    final SharedPreferences prefs = activity.getSharedPreferences("dev.hatch.copyhook", Context.MODE_PRIVATE);

    final TextView tab = new TextView(activity);
    tab.setTag(TAG);
    tab.setText("Ask Hatch");
    tab.setTextColor(Color.WHITE);
    tab.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
    tab.setContentDescription("Ask Hatch to change this app");
    tab.setPadding((int) (10 * dp), (int) (6 * dp), (int) (8 * dp), (int) (6 * dp));
    GradientDrawable shape = new GradientDrawable();
    shape.setColor(0xCC1F1B24);
    float r = 14 * dp;
    shape.setCornerRadii(new float[] {r, r, 0, 0, 0, 0, r, r});
    tab.setBackground(shape);
    tab.setElevation(6 * dp);

    final FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.END | Gravity.TOP);
    final int height = activity.getResources().getDisplayMetrics().heightPixels;
    lp.topMargin = (int) (prefs.getFloat("y", 0.6f) * height);
    final int slop = ViewConfiguration.get(activity).getScaledTouchSlop();

    tab.setOnTouchListener(new View.OnTouchListener() {
      float downY;
      int startTop;
      boolean dragging;

      @Override public boolean onTouch(View v, MotionEvent e) {
        switch (e.getActionMasked()) {
          case MotionEvent.ACTION_DOWN:
            downY = e.getRawY();
            startTop = lp.topMargin;
            dragging = false;
            return true;
          case MotionEvent.ACTION_MOVE:
            float dy = e.getRawY() - downY;
            if (!dragging && Math.abs(dy) > slop) dragging = true;
            if (dragging) {
              int max = Math.max(0, root.getHeight() - v.getHeight());
              lp.topMargin = Math.max(0, Math.min(max, (int) (startTop + dy)));
              v.setLayoutParams(lp);
            }
            return true;
          case MotionEvent.ACTION_UP:
            if (dragging) {
              prefs.edit().putFloat("y", lp.topMargin / (float) Math.max(1, height)).apply();
            } else {
              v.performClick();
              open(activity);
            }
            return true;
          case MotionEvent.ACTION_CANCEL:
            return true;
          default:
            return false;
        }
      }
    });
    root.addView(tab, lp);
  }

  static void open(Activity activity) {
    Intent intent = new Intent(ACTION)
        .setPackage(HATCH)
        .putExtra(EXTRA_PACKAGE, activity.getPackageName())
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    try {
      activity.startActivity(intent);
    } catch (RuntimeException ignored) {
      // Hatch isn't installed any more: the copy still works on its own.
    }
  }

  @Override public Cursor query(Uri uri, String[] p, String s, String[] a, String o) { return null; }
  @Override public String getType(Uri uri) { return null; }
  @Override public Uri insert(Uri uri, ContentValues values) { return null; }
  @Override public int delete(Uri uri, String s, String[] a) { return 0; }
  @Override public int update(Uri uri, ContentValues values, String s, String[] a) { return 0; }
}
