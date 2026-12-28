# Launcher features: what Hatch takes from Lawnchair

Feature reference for the default `home` mini-app (SPEC §3.2) and the native
launcher module `modules/hatch-launcher` (SPEC §3.1). Hatch does not fork or copy
Lawnchair code. This file lists what Lawnchair offers, so Hatch can match the feel.

**Sources (checked 2026-12-05):** Lawnchair README on branch `16-dev` (Lawnchair 16,
based on Android 16 Launcher3, in development); release notes for 15 Beta 1, Beta 2,
Beta 2.1 and Beta 3 (latest tagged, 2026-04-18) plus the nightly; the settings screens
in `lawnchair/src/app/lawnchair/ui/preferences/destinations/*`, the gesture handlers
in `lawnchair/src/app/lawnchair/gestures/handlers/*`, the At a Glance providers in
`lawnchair/src/app/lawnchair/smartspace/provider/*`, and `AndroidManifest.xml`.

**Target:** Samsung Galaxy S23 Ultra, One UI 6+ (Android 14+). Hatch is sideloaded and
is not a system app, so it has no privileged or signature permissions.

## How to read this

- **Priority.** P0: feels broken without it. P1: feels premium. P2: nice later.
- **Where.**
  - **native**: must be in the shell (`modules/hatch-launcher` or the host runtime).
    It cannot be added later by self-editing.
  - **JS**: done in the `home` mini-app with `@hatch/kit`, using native APIs listed
    elsewhere in this file.
  - **JS + native**: the UI is JS, but it needs a native piece. The native piece is
    named in the APIs column and appears in the checklist.
- **LIMIT**: a third-party launcher cannot do this, or cannot do it reliably, on
  Android 14 / One UI 6+. The reason is in the row. A summary is in "Impossible or
  unreliable for a third-party launcher" below.
- "Needs testing on the S23" means the behaviour depends on Samsung's build and must be
  checked on the phone, not assumed.

---

## 1. Home screen, dock and app drawer

### Home screen

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| Be the HOME app | Hatch answers the Home button and shows its own home screen. | P0 | native | HOME/DEFAULT intent filter on the activity; `RoleManager.createRequestRoleIntent(ROLE_HOME)` for `system.openHomePicker()`; `RoleManager.isRoleHeld` for `system.isDefaultHome()`. |
| Wallpaper shows through | The real system wallpaper is visible behind the home screen. | P0 | native | `windowShowWallpaper` theme attribute, transparent React root. |
| Pages | Several home pages, swiped left and right, with a page indicator. | P0 | JS | Gesture handler + Reanimated. |
| Wallpaper scroll with pages | The wallpaper pans slightly as you change pages. | P1 | JS + native | `WallpaperManager.setWallpaperOffsets(windowToken, x, y)` and `setWallpaperOffsetSteps`. One UI may ignore offsets for some wallpapers: needs testing on the S23. |
| Long-press empty space menu | Long-press on empty space shows Wallpaper, Widgets, Home settings. | P0 | JS + native | Wallpaper entry opens `Intent.ACTION_SET_WALLPAPER` (system picker). Widgets entry opens the widget picker (section 4). |
| Drag and drop | Move icons, folders and widgets around the grid and between pages. | P0 | JS | Gesture handler + Reanimated. Layout saved in `home/layout.json`. |
| Add from drawer | Drag an app out of the drawer onto the home screen. | P0 | JS | |
| Remove from home | Remove an icon or widget from the home screen without uninstalling. | P0 | JS | |
| Add new apps to home | Newly installed apps get an icon on the home screen automatically (toggle). | P1 | JS + native | Needs the `apps:changed` event with an "added" reason from `LauncherApps.Callback.onPackageAdded`. |
| Install progress icons | An app being installed from the store shows its icon with a progress ring. | P2 | JS + native | `LauncherApps.getAllPackageInstallerSessions()`, `PackageInstaller.SessionCallback` (launcher only). |
| Lock home screen | Stop accidental moves; editing is turned off until unlocked. | P1 | JS | |
| Clear home screen | Remove every item from the home screen in one go. | P2 | JS | Also reachable by asking. |
| Infinite scrolling | Swiping past the last page wraps to the first. | P2 | JS | |
| Tilt to swipe pages | Tilting the phone changes page. | P2 | JS | `expo-sensors`. |
| Home button returns to page 1 | Pressing Home while on home goes to the first page and closes the drawer, folders and the bar. | P0 | native | `onNewIntent` with `ACTION_MAIN` + `CATEGORY_HOME` while resumed emits `home:pressed` (SPEC §3.1). |
| Back on home | Back closes the topmost thing: bar, then folder, then drawer. Never leaves home. | P0 | native | `OnBackPressedDispatcher` / `OnBackInvokedCallback` (Android 13+ predictive back) emitting `home:back`. |
| Status bar options | Show or hide the status bar, light or dark status bar icons. | P2 | JS | React Native `StatusBar` is enough. |
| Top shadow | A soft gradient behind the status bar so icons stay readable on bright wallpapers. | P1 | JS | `expo-linear-gradient`. |
| Home screen rotation | Allow landscape on the home screen (toggle). | P2 | native | `Activity.setRequestedOrientation`. Default is portrait. |
| Deck layout | A layout with no app drawer: every app lives on the home pages. | P2 | JS | A `layout.json` mode. |
| Feed page (-1 screen) | Swiping right from page 1 shows the Google Discover feed. | P2 | LIMIT | Needs the Google app's launcher overlay, which only accepts allow-listed launchers. Lawnchair needs a separate bridge app (Lawnfeed). Hatch can put its own JS page there instead. |
| Backup and restore of the layout | Save and restore the home layout. | P1 | JS | Already covered by `layout.json` + git history and SPEC §13 backup. |
| Import from Nova / other launchers | Bring over grid, dock, widgets, folders. | P2 | JS | New in Lawnchair 15 Beta 3. Reads the other launcher's backup file. |
| Restart launcher | Reload the home screen. | P1 | native | Host runtime reloads the `home` instance; same path as safe mode. |

### Dock

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| Dock | A row of favourite apps that stays put across pages. | P0 | JS | Must sit above the Hatch bar using `useHatchBarInset()`. |
| Dock size | Number of dock icons; Lawnchair also allows rows and pages in the dock. | P1 | JS | "Make my dock smaller" edits this. |
| Dock background | Optional background behind the dock, with colour, opacity and corner radius. | P1 | JS | |
| Dock labels | Show app names under dock icons (off by default). | P2 | JS | |
| Dock margins and padding | Fine-tune the dock's spacing. | P2 | JS | |
| Widgets in the dock | Place a widget inside the dock. | P2 | JS | Uses `<HatchWidget>`. |
| Dock search bar (QSB) | A search pill under the dock. | n/a | n/a | Replaced by the Hatch bar. See "Clashes with the Hatch bar". |

### App drawer

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| Installed app list | Every launchable app, kept up to date on install, uninstall and update. | P0 | native | `LauncherApps.getActivityList(null, user)` for every `UserHandle` in `LauncherApps.getProfiles()`; `LauncherApps.Callback` for `apps:changed`. |
| Alphabetical drawer | Swipe up on empty home space to open a scrolling A-Z grid of apps. | P0 | JS | FlashList (SPEC §3.2). Sorted with locale-aware collation. |
| Fast scroller | A letter scrubber on the side to jump through the list. | P1 | JS | Lawnchair: "Show scrollbar". |
| Drawer columns, row height, padding | Grid density of the drawer. | P1 | JS | |
| Background opacity | How much the wallpaper shows through the drawer. | P1 | JS | |
| Remember scroll position | The drawer reopens where you left it (toggle). | P2 | JS | |
| App suggestions row | A top row of apps you are likely to open next. | P1 | JS + native | Pixel uses `AppPredictionManager` (system API, LIMIT). Third-party path: `UsageStatsManager` with `PACKAGE_USAGE_STATS` (special access the user grants in Settings). Ranking is JS. |
| Blocked suggestions | Stop an app from ever being suggested. | P2 | JS | |
| Work profile tab | Personal and Work tabs when a work profile exists. | P1 | JS + native | `apps.list()` returns the `UserHandle` per app; icons get the work badge via `PackageManager.getUserBadgedIcon`. |
| Pause work apps | A toggle on the Work tab to pause the work profile. | P1 | native | `UserManager.requestQuietModeEnabled` (allowed for the default launcher), `UserManager.isQuietModeEnabled`. |
| Private Space | A hidden, locked profile shown at the bottom of the drawer (Android 15+). | P2 | native | `LauncherApps.getLauncherUserInfo`, `ACCESS_HIDDEN_PROFILES` (granted to the default home app). Samsung ships Secure Folder; whether One UI exposes Private Space to third-party launchers needs testing on the S23. |
| Archived apps | Apps archived by the system still show, with a cloud mark; tap to restore. | P2 | native | Android 15: `LauncherActivityInfo` archived state, `PackageInstaller.requestUnarchive`. |
| Suspended / paused apps greyed out | Apps paused by Digital Wellbeing or focus mode look grey. | P1 | JS + native | `ApplicationInfo.FLAG_SUSPENDED`, `LauncherApps.Callback.onPackagesSuspended`/`Unsuspended`. Include `suspended` in `apps.list()`. |
| Drawer folders | Your own folders inside the drawer. | P2 | JS | New in Lawnchair 15. |
| Auto-categorise ("Caddy") | Sort the whole drawer into category folders automatically. | P2 | JS + native | Needs `ApplicationInfo.category` in `apps.list()` (cheap to include now). |
| Drawer haptics | A light tick while scrolling past letters. | P2 | JS | `expo-haptics`. |

---

## 2. Search, folders, gestures

### Search

All of these live in the Hatch bar's search mode (SPEC §3.2). The Hatch bar is the only
search field on home.

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| App search | Typed or spoken text filters apps by name; Enter launches the top hit. | P0 | JS | |
| "Make: <text>" suggestion | When nothing matches, the first suggestion offers to make a new app. | P0 | JS | Hatch-only. |
| Fuzzy matching | Finds apps despite typos and initials ("gmap" finds Google Maps). | P1 | JS | |
| App shortcuts in results | Results include shortcuts such as "New message" or "Navigate home". | P1 | JS + native | `LauncherApps.getShortcuts` (needs the default-launcher shortcut host permission). |
| Contacts in results | People matching the text, with call and message actions. | P2 | JS | `expo-contacts` (`READ_CONTACTS`). |
| Calculator | "12*7" shows the answer inline. | P2 | JS | |
| Web search hand-off | Last result: search the web in the default browser. | P1 | JS | `Linking.openURL` with a search URL. |
| Web suggestions | Live suggestions from a search engine as you type. | P2 | JS | Network fetch. |
| Settings search | Results for Android settings pages ("wifi", "battery"). | P2 | JS + native | The full Settings search index needs `READ_SEARCH_INDEXABLES` (privileged, LIMIT). Fallback: a fixed list of public `Settings.ACTION_*` intents, launched through a native `system.openSettings(action)`. |
| Files search | Matching files on the phone. | P2 | JS + native | `MediaStore` queries; needs media or all-files permission. |
| Search history | Recent searches shown when the bar opens. | P2 | JS | |
| Global on-device search (ASI) | Pixel's system-wide search of messages, settings and app content. | P2 | LIMIT | Needs Android System Intelligence and system search permissions. Not available to third-party launchers. |
| Hidden apps in search | Hidden apps show up only if you type the full name (setting). | P1 | JS | See section 6. |

### Folders

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| Make a folder | Drop one icon on another to make a folder. | P0 | JS | |
| Open folder | Tap opens the folder with a grow animation from the folder icon. | P0 | JS | Reanimated. |
| Rename folder | Tap the folder title to rename it. | P0 | JS | |
| Folder preview icon | The folder icon shows small previews of the first apps inside. | P0 | JS | |
| Folder shape and background | Shape and opacity of the folder icon and open panel. | P1 | JS | Same shape set as app icons. |
| Folder grid size | Maximum columns and rows inside a folder, with paging when full. | P1 | JS | |
| Folder labels | Show or hide labels inside folders. | P2 | JS | |
| Folder animation speed | Slower or faster open and close. | P2 | JS | |
| Reorder inside folder | Drag to reorder apps in an open folder. | P0 | JS | |
| Notification dots on folders | A folder shows a dot if any app inside has one. | P1 | JS | Uses `notifications:counts`. |

### Gestures

Lawnchair lets you map each gesture to an action. Its actions are: do nothing, sleep,
open Recents, open notifications, open Quick Settings, open an app, open the app drawer,
open app search, open search, open the assistant.

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| Swipe up on empty space | Opens the app drawer. | P0 | JS | Must not start inside the Hatch bar or the system gesture zone. |
| Swipe down on empty space | Pulls down the notification shade. | P0 | native | `StatusBarManager.expandNotificationsPanel()` via reflection with `EXPAND_STATUS_BAR` (normal permission). This is a hidden API: if blocked, fall back to an accessibility service with `GLOBAL_ACTION_NOTIFICATIONS`. Needs testing on the S23. |
| Swipe down to Quick Settings | Opens Quick Settings directly (mappable action). | P2 | native | `expandSettingsPanel()` via reflection, or `GLOBAL_ACTION_QUICK_SETTINGS`. |
| Double tap to sleep | Double tap empty space to turn the screen off. | P1 | native | Preferred: `AccessibilityService.performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)` (Android 9+). Alternative `DevicePolicyManager.lockNow()` needs device admin and may force PIN instead of fingerprint on the next unlock. Sideloaded apps hit Android 13+ "restricted settings": the user must tap "Allow restricted settings" in App info before turning on the accessibility service. |
| Open Recents | A mappable action that opens the Recents screen. | P2 | native | `GLOBAL_ACTION_RECENTS` through the same accessibility service. Recents itself stays One UI's. |
| Open assistant | A mappable action that opens the phone's assistant. | P2 | JS + native | `Intent.ACTION_VOICE_COMMAND` / `ACTION_ASSIST` through a native `system.openAssistant()`. |
| Open an app | Map a gesture to launch a chosen app. | P2 | JS | `apps.launch`. |
| Two-finger swipe up / down | Extra mappable gestures. | P2 | JS | Two-finger long-press is reserved for the Hatch bar (SPEC §4.0). |
| Home button action | What Home does when already on home. | P0 | native | See "Home button returns to page 1". Fixed, not mappable in v1. |
| Gesture remapping | Choose the action for each gesture. | P2 | JS | In Hatch this is done by asking ("double tap opens the camera"). Native side: each action above must exist as a callable API. |

---

## 3. Icons and icon packs, labels, grid

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| App icons | Real app icons, cached, fast to draw. | P0 | native | `LauncherActivityInfo.getIcon(density)` / `getBadgedIcon`; render to a cached PNG; invalidate on `onPackageChanged` (SPEC `apps.icon`). |
| Adaptive icon shapes | All icons share one mask shape. | P0 | native | Draw `AdaptiveIconDrawable` foreground + background through a `Path` mask. Default shape: follow the system shape. |
| Shape choice | Circle, squircle, rounded square, One UI shape, Material 3 "cookie" shapes and more, plus a custom corner editor. | P1 | native | Shape passed as a parameter (preset name or corner spec) to `apps.icon`. The shape picker UI is JS. |
| Legacy icon wrapping ("auto-adaptive") | Old square or odd-shaped icons get placed on a shaped background so they match. | P1 | native | Scale the legacy bitmap into an adaptive container; background colour from `Palette` or a set lightness. |
| Themed icons (Material You) | Icons drawn in one tint from the wallpaper colours. | P1 | native | `AdaptiveIconDrawable.getMonochrome()` (Android 13+), tinted with `system_accent1_*` / `system_neutral1_*`. Apps without a monochrome layer: Lawnchair offers a fallback source (icon pack or a greyscale of the icon). Options: off, home only, home and drawer. |
| Icon packs | Use an icon pack from the Play Store (ADW / Nova format). | P1 | native | Discover packs with `PackageManager.queryIntentActivities` for `org.adw.launcher.THEMES` / `com.novalauncher.THEME`; parse `res/xml/appfilter.xml` (or `assets/appfilter.xml`) via `createPackageContext`; load drawables by name. Support `iconback`/`iconmask`/`iconupon` for unmatched apps (P2). |
| Per-app icon change | Pick a different icon for one app, from any installed pack. | P1 | JS + native | Native: `iconPacks.list()`, `iconPacks.icons(pack)` (name + preview URI). Choice stored in `layout.json`. |
| Per-app label change | Rename an app on home and in the drawer. | P1 | JS | |
| Reset custom icons | Undo all per-app icon changes. | P2 | JS | |
| Icon shadow | Soft shadow under icons. | P2 | JS | |
| Work profile badge | Small briefcase on work apps. | P1 | native | `PackageManager.getUserBadgedIcon`. |
| Mini-app badge | Hatch mini-apps get a subtle badge to tell them apart. | P0 | JS | Hatch-only (SPEC §3.2). |
| Auto-generated mini-app icons | Mini-apps get an icon in the same shape and style as other apps. | P0 | JS | Style from `design/DESIGN.md`. |
| Labels on/off and size | Show or hide app names; text size; one or two lines. | P1 | JS | Separate settings for home, dock, drawer and folders. |
| Label colour | Light or dark text to suit the wallpaper. | P1 | JS | Default from wallpaper colour hints (`WallpaperColors.HINT_SUPPORTS_DARK_TEXT`). |
| Home grid size | Columns and rows on the home screen (Lawnchair allows up to 10 x 10, or 20 x 20 as an experiment). | P0 | JS | Default from `design/DESIGN.md`. "Make my icons smaller" edits this. |
| Icon size | Icon size independent of grid size. | P1 | JS | |
| Grid padding | Horizontal and vertical padding of the home grid. | P2 | JS | |
| Fonts | Choose the launcher font, including your own OTF/TTF files. | P2 | JS | `theme.json` font. Runtime font loading needs `expo-font`: confirm it is in the shell (`sdk/NATIVE_LIBS.md`). |
| Long-press app menu | Shortcuts, App info, Uninstall, Hide; mini-apps get their own items. | P0 | JS + native | `apps.shortcuts`, `apps.info` (`LauncherApps.startAppDetailsActivity`), `apps.uninstall` (`Intent.ACTION_DELETE`, needs `REQUEST_DELETE_PACKAGES`). |
| App shortcuts (long-press) | The app's own shortcuts ("New chat") in the long-press menu, launchable. | P0 | native | `LauncherApps.getShortcuts(ShortcutQuery)` with `FLAG_MATCH_DYNAMIC | FLAG_MATCH_MANIFEST | FLAG_MATCH_PINNED`; `LauncherApps.getShortcutIconDrawable`; `LauncherApps.startShortcut`. Only works while Hatch is the default home (`hasShortcutHostPermission()`). |
| Pin a shortcut to home | Drag a shortcut from the menu onto the home screen as its own icon. | P1 | JS + native | `LauncherApps.pinShortcuts(pkg, ids, user)` so it survives app updates. |
| Apps asking to add a shortcut or widget | When an app asks "Add to home screen?", Hatch shows the request and places the item. | P1 | native | A confirm activity for `LauncherApps.ACTION_CONFIRM_PIN_SHORTCUT` and `ACTION_CONFIRM_PIN_APPWIDGET`; `LauncherApps.getPinItemRequest(intent)`, `PinItemRequest.accept()`. Emits `pin:request` to home. Legacy `INSTALL_SHORTCUT` broadcast: P2. |
| Edit the long-press menu | Reorder or hide items in the long-press menu. | P2 | JS | |
| Widgets from long-press | "Widgets" item lists this app's widgets. | P2 | JS + native | Uses the widget provider list filtered by package. |

---

## 4. Widgets, At a Glance, notification dots

### Widgets

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| Widget hosting | Real Android widgets live on the home screen. | P0 | native | `AppWidgetHost` (one host id, `startListening` in `onStart`, `stopListening` in `onStop`), `AppWidgetHost.createView`, `<HatchWidget id>` native view (SPEC §3.1). |
| Widget picker | A sheet listing every widget, grouped by app, with previews. | P0 | JS + native | `AppWidgetManager.getInstalledProvidersForProfile`; previews from `loadPreviewImage` or Android 12+ `previewLayout` (a `RemoteViews`, so render it in a native preview view). Expose `widgets.providers()` and `<HatchWidgetPreview>`. |
| Bind permission | First time, ask the user to allow Hatch to add widgets. | P0 | native | `AppWidgetManager.bindAppWidgetIdIfAllowed`, else `ACTION_APPWIDGET_BIND` activity for result. |
| Configure step | Widgets that need setup (choose a city, a contact) show their setup screen. | P0 | native | `AppWidgetHost.startAppWidgetConfigureActivityForResult`. Lawnchair 15 Beta 2.1 fixed this failing on Android 14+: test it on the S23. |
| Reconfigure | Long-press a widget, "Widget settings", to change its setup later. | P1 | native | Android 12+ `WIDGET_FEATURE_RECONFIGURABLE`; same configure call. |
| Resize | Drag handles resize a widget on the grid. | P0 | JS + native | Handles are JS. Native: `AppWidgetHostView.updateAppWidgetSize` (Android 12+ list of `SizeF`) so the widget relayouts; respect `minResizeWidth/Height`, `maxResizeWidth/Height`, `resizeMode`, `targetCellWidth/Height`. |
| Remove size limits | Let any widget be resized past its own limits (setting). | P2 | JS | |
| Keep widgets alive | Widgets survive home reloads and self-edits; ids are freed when a widget is removed. | P0 | native | Widget views owned by native and reattached by id; `AppWidgetHost.deleteAppWidgetId` on remove; restore ids after backup with `ACTION_APPWIDGET_HOST_RESTORED`. |
| Widget click launches | Taps inside widgets open the right screen with a launch animation. | P0 | native | `AppWidgetHostView` handles `PendingIntent` clicks itself; nothing extra needed for basic launches. |
| Rounded widget corners | Clip widgets to the theme radius. | P1 | native | `clipToOutline` on the host view; Android 12+ `system_app_widget_background_radius`. Prop on `<HatchWidget>`. |
| Widget padding | Extra padding inside a widget cell. | P2 | JS | |
| Widgets over each other | Allow widgets to overlap (setting). | P2 | JS | |
| Widget dark/light colours | Widgets follow light/dark and dynamic colours. | P1 | native | Pass `Configuration.uiMode` changes through to the host views; Android 12+ widgets read dynamic colours themselves. |

### At a Glance

Lawnchair's At a Glance shows date and time, calendar events, weather, battery
charging state, flashlight on, now playing, and can use Google's version or Smartspacer.
The Google version is read from the Google app's own widget. Pixel's real At a Glance
comes from `SmartspaceManager`, a system API.

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| Date and time | Big date line at the top of page 1; tap opens the calendar. | P0 | JS | |
| Next calendar event | Shows the next event today. | P1 | JS | `expo-calendar`. |
| Next alarm | Shows the next alarm time. | P1 | native | `AlarmManager.getNextAlarmClock()`; `ACTION_NEXT_ALARM_CLOCK_CHANGED` broadcast. |
| Weather | Current temperature and icon. | P1 | JS | `expo-location` + a weather web API. |
| Battery charging | "Charging, 80 %" while plugged in; low-battery note. | P1 | native | `ACTION_BATTERY_CHANGED` sticky broadcast; emit `battery:changed`. Check whether `hatch.device` already covers it. |
| Now playing | Song and artist from whatever is playing, tap to open the player. | P1 | native | `MediaSessionManager.getActiveSessions(listenerComponent)`, which needs the same notification listener as dots. Emit `media:changed`. |
| Flashlight on | Shows when the torch is on, tap to turn it off. | P2 | native | `CameraManager.registerTorchCallback`, `setTorchMode`. |
| Smartspacer | Use the Smartspacer app as the data source. | P2 | native | Smartspacer's own SDK and permission. Skip for v1. |
| Pixel At a Glance internals | Google's own cards (boarding passes, packages, doorbell). | P2 | LIMIT | `SmartspaceManager` needs `MANAGE_SMARTSPACE` (system only). Reading the Google app's widget is fragile and not worth it. Hatch builds its own from the sources above. |
| Non-Gregorian calendars | Persian or lunar date line. | P2 | JS | `Intl`. |

### Notification dots

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| Dots on icons | A dot on any app with unread notifications. | P0 | native | `NotificationListenerService`, `getActiveNotifications()`, `onNotificationPosted`/`Removed`; respect `NotificationChannel.canShowBadge()` and the ongoing/group-summary flags; emit `notifications:counts` per package and user (SPEC §3.1). |
| Notification access prompt | Explain and open the notification access screen. | P0 | native | `Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS` (Android 11+). Sideloaded app: Android 13+ "restricted settings" may block the toggle until the user taps "Allow restricted settings" in App info. Needs testing on the S23, and the onboarding copy must cover it. |
| Count on the dot | Show the number instead of a plain dot. | P1 | JS | `Notification.number` or the count of notifications. |
| Dot colour | Dot colour follows the icon or the theme accent. | P2 | JS | |
| Notifications in long-press | The long-press menu shows the app's latest notification, swipe to dismiss. | P2 | native | `cancelNotification(key)` from the listener; tap fires `contentIntent`. |

---

## 5. Theming and Material You

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| Colours from the wallpaper | The whole launcher and every mini-app use Material You colours. | P0 | native | Android 12+ `android.R.color.system_accent1_*`, `accent2`, `accent3`, `neutral1`, `neutral2` tones; `WallpaperManager.getWallpaperColors(FLAG_SYSTEM)`; `addOnColorsChangedListener` for live updates (SPEC `wallpaper.colors()`). |
| Live update on wallpaper change | Change the wallpaper and colours follow within a second. | P0 | native | Also listen for configuration changes (One UI applies the palette through a config change). Handle `uiMode`/`assetsPaths` changes without recreating the activity. |
| Light, dark, follow system | Theme mode. | P0 | JS | `Appearance` in RN; kit theme. |
| Match wallpaper brightness | Dark text and theme on a light wallpaper, light on dark. | P1 | JS + native | `WallpaperColors.getColorHints()` / `HINT_SUPPORTS_DARK_TEXT`, returned by `wallpaper.colors()`. |
| Accent colour override | Pick your own accent instead of the wallpaper's. | P1 | JS | `theme.json`. |
| Blur behind drawer | The drawer blurs the wallpaper behind it. | P2 | native | Android 12+ `Window.setBackgroundBlurRadius` / `FLAG_BLUR_BEHIND`, only if `WindowManager.isCrossWindowBlurEnabled()` (Samsung may turn it off in power saving). Lawnchair marks it experimental. |
| Set wallpaper | Change wallpaper from the home menu. | P1 | native | `Intent.ACTION_SET_WALLPAPER` to the system picker. Setting one directly: `WallpaperManager.setBitmap` (`SET_WALLPAPER`), P2. |
| Recent wallpapers carousel | Quick switch between recent wallpapers. | P2 | LIMIT | Pixel reads its wallpaper picker's history; no public API for that. Hatch could keep its own history of wallpapers it set (P2). |
| Wallpaper depth / zoom | Wallpaper zooms slightly when the drawer opens or an app launches. | P2 | LIMIT | `WallpaperManager.setWallpaperZoomOut` is a hidden API; may be blocked by the hidden-API policy. Needs testing on the S23; do not rely on it. |
| Fonts | See section 3. | P2 | JS | |

---

## 6. Hidden apps

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| Hide an app | Hidden apps vanish from the drawer and suggestions. | P0 | JS | List kept in `layout.json`. "Hide" is in the long-press menu (SPEC §3.2). |
| Hidden apps list | A screen to see and unhide hidden apps (select all, invert, reset). | P1 | JS | |
| Hidden apps in search | Show hidden apps in search: never, only if the full name is typed, always. Default: full name. | P1 | JS | |
| Lock hidden apps | Ask for fingerprint before showing hidden apps. | P2 | native | `BiometricPrompt` (androidx.biometric). Lawnchair has no such lock; Samsung Secure Folder exists. |

---

## 7. Animations

| Feature | What it does | Pri | Where | Android APIs / notes |
|---|---|---|---|---|
| App open from icon | The app grows out of the tapped icon. | P0 | native | `ActivityOptions.makeClipRevealAnimation` or `makeScaleUpAnimation` with the icon bounds, passed to `LauncherApps.startMainActivity(component, user, sourceBounds, opts)`. Android 12+ shows the app's splash screen on top. |
| Quickstep app-open/close transitions | Pixel's shared-element launch and close where the window morphs from and into the icon. | P2 | LIMIT | Needs `ActivityOptions.makeRemoteAnimation` / `RemoteTransition` with `CONTROL_REMOTE_APP_TRANSITION_ANIMATIONS` (signature/privileged) and being the system Recents provider. Not possible for a sideloaded launcher. |
| App close into icon (swipe home) | Swiping home shrinks the app back into its icon. Not wanted (owner, 2026-12-18): closing is quick and clean. | no | native, LIMIT | `GestureNavContract`: the system Recents provider passes a contract in the HOME intent extras, and the launcher replies with the icon position. On One UI the Recents provider is One UI Home, which Lawnchair reports as glitchy (it added a toggle to turn this off in 15 Beta 2.1). Implement only behind a setting, after testing on the S23. Otherwise the system default close animation plays. |
| Recents screen, taskbar, Recents gestures | Custom Recents screen, its actions and a taskbar. | n/a | LIMIT | Only the system Recents provider (One UI Home on Samsung) can do this. Lawnchair needs root (QuickSwitch). Out of scope. |
| Return-home spring | Pressing Home on home springs back to page 1. | P1 | JS | On `home:pressed`. |
| Drawer open and close | Drawer follows the finger and settles with a spring; home fades and scales slightly. | P0 | JS | Reanimated, gesture-driven. |
| Page swipe | Pages follow the finger with native-feeling fling and overscroll. | P0 | JS | |
| Folder open and close | Folder grows from its icon and shrinks back. | P0 | JS | Speed setting is P2. |
| Icon press feedback | Icons shrink a little under the finger. | P1 | JS | |
| Drag lift | A picked-up icon lifts and scales, others make room. | P1 | JS | |
| Long-press menu pop | The menu pops from the icon. | P1 | JS | |
| Haptics | Light ticks on long-press, drop, page snap. Lawnchair has levels: none, minimal, default, expressive. | P1 | JS | `expo-haptics`. |
| Widget resize animation | Smooth resize while dragging handles. | P2 | JS | |
| Unlock animation | Home icons fly in after unlock. | P2 | LIMIT | Pixel drives this through Quickstep and the keyguard; not available to third-party launchers. A JS fade-in on `onResume` after unlock is possible (P2). |

---

## Clashes with the Hatch bar

The Hatch bar (SPEC §4.0) is the one AI and search element. These Lawnchair features
conflict with it. Resolution for each:

1. **Dock search bar (QSB) and Google search widget slot.** Lawnchair puts a search
   pill under the dock. Hatch has no QSB: the Hatch bar is the search. Users may still
   add the Google search widget from the widget picker as a normal widget.
2. **App drawer search field.** Lawnchair puts a search field at the top of the drawer,
   with "automatically show keyboard". Hatch's drawer has no field of its own. Typing in
   the Hatch bar while the drawer is open filters the drawer in place. Opening the
   drawer does not raise the keyboard.
3. **Search results list.** Lawnchair shows apps, shortcuts, people, settings, files,
   calculator and web. Hatch keeps one list in the bar's search mode, ordered: matching
   apps, matching shortcuts, then "Make: <what you said>", then the other providers (P2),
   and "Search the web" last. An exact app match is first so typing a name and pressing
   Enter always launches.
4. **Swipe up on home.** Lawnchair: swipe up anywhere opens the drawer. Hatch: swipe up
   on empty space opens the drawer; swipe up that starts on the bar opens the bar's
   conversation sheet (on home: recent builds). The bar's hit area owns its gestures.
   Swipes starting in the system gesture zone below the bar belong to Android.
5. **Swipe down and "open search" gestures.** Lawnchair can map swipe down, double tap
   or two-finger swipes to "open search" or "open app search". In Hatch these actions
   mean "open the Hatch bar in typing mode". Default swipe down stays "notification
   shade".
6. **Two-finger gestures.** Lawnchair maps two-finger swipe up and down. Hatch reserves
   two-finger long-press for opening the bar (SPEC §4.0). Two-finger swipes stay free
   and mappable.
7. **Long-press.** Lawnchair: long-press empty space opens the home menu. Hatch: same on
   empty space; long-press on the bar is the bar's own (hold to talk, drag for point-at,
   hold 3 s for the safe-mode menu). The two targets never overlap.
8. **"Open assistant" gesture.** Lawnchair can open Google Assistant. Pressing and holding
   the Hatch bar talks to Hatch, not the system assistant. The system assistant (side key,
   corner swipe) is left alone. A mappable "open assistant" action remains available (P2).
9. **Dock position.** Lawnchair's dock sits at the very bottom. Hatch's bar sits there, so
   the dock goes above the bar using `useHatchBarInset()`, and the drawer's last row is
   padded by the same inset.
10. **Home settings screen.** Lawnchair has a large settings tree. Hatch changes home by
    asking ("make my dock smaller"), which edits `layout.json` or `theme.json`. A small
    settings screen still exists for things that need a system screen: default home,
    notification access, usage access, accessibility (double tap to sleep), widget
    binding, wallpaper.
11. **Home and Back.** Lawnchair maps the Home button. In Hatch, Home on home first
    collapses the bar and hides the keyboard, then closes folders and drawer, then goes
    to page 1. Back follows the same order but never leaves home.
12. **Feed page (-1 screen).** Not a clash today, but if Hatch adds a left page it must
    not move the bar; the bar stays fixed while pages scroll under it.

---

## Impossible or unreliable for a third-party launcher (Android 14 / One UI 6+)

- **Quickstep transitions and Recents.** Remote app-open/close animations, the Recents
  screen, Recents actions and the taskbar need the system Recents provider and the
  privileged `CONTROL_REMOTE_APP_TRANSITION_ANIMATIONS`. On Samsung, One UI Home keeps
  Recents. Hatch uses `ActivityOptions` clip-reveal or scale-up instead.
- **App close into icon (`GestureNavContract`).** Depends on One UI Home cooperating;
  Lawnchair reports glitches on One UI. Unreliable: behind a setting, test on the S23.
- **Pixel At a Glance internals** (`SmartspaceManager`, `MANAGE_SMARTSPACE`). Hatch builds
  its own from calendar, alarm, weather, battery, media and torch.
- **Pixel app predictions** (`AppPredictionManager`). Use `UsageStatsManager` instead.
- **ASI global search and full Settings search index** (system permissions).
- **Google Discover feed page.** Needs the Google app to accept Hatch as an overlay host.
- **Wallpaper zoom/depth** (`setWallpaperZoomOut` is hidden). Unreliable.
- **Recent wallpapers carousel.** No public history API.
- **Unlock fly-in animation.** Driven by Quickstep and keyguard.
- **App pausing / force stop** (`SUSPEND_APPS`, `FORCE_STOP_PACKAGES`). Root only.
- **Private Space.** Public API exists on Android 15+, but Samsung uses Secure Folder;
  needs testing on the S23.
- **Swipe down for the shade** uses a hidden API by reflection. Expected to work; keep the
  accessibility fallback.
- **Notification listener and accessibility service** are subject to Android 13+
  "restricted settings" for sideloaded apps. Possible, but the user needs one extra step.

---

## Native items for modules/hatch-launcher

Every P0 and P1 native item above (including the native half of "JS + native" rows).
Tick these off in step A4. P2 and LIMIT items are left out on purpose.

A4 status: `[x]` built and in the APK, `[~]` partial (the note says what is
missing). Built is not the same as tried: nothing here has run on the S23 yet;
the owner test steps in TESTING.md are the first real check.

**Home activity and system**
- [x] P0 HOME activity with `windowShowWallpaper` and a transparent React root
- [x] P0 `system.isDefaultHome()` and `system.openHomePicker()` (`RoleManager`, `ROLE_HOME`)
- [x] P0 `home:pressed` event from `onNewIntent` while resumed
- [x] P0 `home:back` event via `OnBackPressedDispatcher` / `OnBackInvokedCallback`; home never finishes
- [x] P0 Handle config changes (`uiMode`, orientation, palette) without recreating the activity
- [x] P1 Restart the home instance from native (shared with safe mode)

**Apps**
- [x] P0 `apps.list()` across all profiles (`LauncherApps.getActivityList`, `getProfiles`), including `user`, `category`, `suspended`
- [x] P0 `apps:changed` events from `LauncherApps.Callback` (added, removed, changed, suspended, unsuspended)
- [x] P0 `apps.launch(pkg, {fromRect, user})` with `LauncherApps.startMainActivity` + `ActivityOptions.makeClipRevealAnimation` / `makeScaleUpAnimation` (scale-up only: clip reveal looks the same from a launcher without Quickstep's window morph)
- [x] P0 `apps.info(pkg)` (`LauncherApps.startAppDetailsActivity`) and `apps.uninstall(pkg)` (`ACTION_DELETE`, `REQUEST_DELETE_PACKAGES`)
- [x] P0 `apps.shortcuts(pkg)`, shortcut icons and `apps.launchShortcut(...)` (`LauncherApps.getShortcuts`, `getShortcutIconDrawable`, `startShortcut`)
- [x] P1 `apps.pinShortcut(...)` (`LauncherApps.pinShortcuts`)
- [x] P1 Confirm activity for `ACTION_CONFIRM_PIN_SHORTCUT` and `ACTION_CONFIRM_PIN_APPWIDGET`, emitting `pin:request` (`PinItemRequest.accept`)
- [x] P1 Work profile: badged icons (`getUserBadgedIcon`) and `profiles.setPaused(user, bool)` (`UserManager.requestQuietModeEnabled`, `isQuietModeEnabled`)
- [x] P1 Usage data for suggestions: `usage.recent()` via `UsageStatsManager`, plus `system.openUsageAccess()` (`ACTION_USAGE_ACCESS_SETTINGS`)

**Icons**
- [x] P0 `apps.icon(pkg, {shape, size, user})`: cached PNG URI, adaptive icon masking, invalidated on package change
- [~] P1 Shape presets and custom corner shapes as an `apps.icon` parameter (Android app icons only; mini-app icons come from the runtime's generator in the system shape, so the grid matches Recents)
- [x] P1 Legacy icon wrapping onto a shaped background
- [x] P1 Themed (monochrome) icons tinted with the system palette (`AdaptiveIconDrawable.getMonochrome`)
- [x] P1 Icon packs: `iconPacks.list()`, `iconPacks.icons(pack)`, and `apps.icon(..., {pack})` (ADW/Nova `appfilter.xml`)

**Widgets**
- [x] P0 `AppWidgetHost` lifecycle (`startListening` / `stopListening`), id allocate and delete
- [x] P0 `<HatchWidget id>` native view that survives JS reloads and self-edits
- [x] P0 `widgets.providers()` with labels and previews, plus `<HatchWidgetPreview>` for `previewLayout`
- [x] P0 Bind flow (`bindAppWidgetIdIfAllowed`, `ACTION_APPWIDGET_BIND`)
- [~] P0 Configure flow (`startAppWidgetConfigureActivityForResult`), tested on the S23 (Android 14+ regression in Lawnchair) (built; the S23 test is still to do)
- [x] P0 Resize: `AppWidgetHostView.updateAppWidgetSize` and provider size limits exposed to JS
- [x] P0 Restore widget ids after backup (`ACTION_APPWIDGET_HOST_RESTORED`)
- [x] P1 Reconfigure for `WIDGET_FEATURE_RECONFIGURABLE` widgets
- [x] P1 Rounded corners prop on `<HatchWidget>` (`clipToOutline`)
- [~] P1 Pass light/dark and palette changes to widget views (widgets get `updateAppWidgetOptions` on every config change so they re-layout; widgets that cache their colours until their own update are not forced)

**Notifications and media**
- [x] P0 `NotificationListenerService` emitting `notifications:counts` per package and user (respect `canShowBadge`)
- [~] P0 `system.openNotificationAccess()` (`ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS`) and `notifications.hasAccess()`; check the restricted-settings step on the S23 (built; the restricted-settings step on the S23 is still to check, see PROGRESS.md)
- [x] P1 `media:changed` now-playing events and `media.open()` (`MediaSessionManager.getActiveSessions` via the listener)

**Wallpaper and colours**
- [x] P0 `wallpaper.colors()` with Material You tones (`system_accent*`, `system_neutral*`) and colour hints
- [x] P0 Live `wallpaper:changed` / `colors:changed` events (`addOnColorsChangedListener` + config changes)
- [x] P1 `wallpaper.setOffsets(x, steps)` for page scroll (`setWallpaperOffsets`, `setWallpaperOffsetSteps`)
- [x] P1 `system.openWallpaperPicker()` (`ACTION_SET_WALLPAPER`)

**Gestures and system actions**
- [x] P0 `system.expandNotifications()` (reflection on `StatusBarManager`, `EXPAND_STATUS_BAR`), with accessibility fallback
- [x] P1 `system.lockScreen()` for double tap to sleep via an accessibility service (`GLOBAL_ACTION_LOCK_SCREEN`), plus `system.openAccessibilitySettings()`

**At a Glance data**
- [x] P1 `system.nextAlarm()` and `alarm:changed` (`AlarmManager.getNextAlarmClock`)
- [x] P1 `battery:changed` (`ACTION_BATTERY_CHANGED`), unless `hatch.device` already covers it
