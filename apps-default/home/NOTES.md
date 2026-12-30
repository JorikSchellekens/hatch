# Home

- The home screen. Runs in its own instance in the HOME activity, over the wallpaper.
- Where things sit is in layout.json (see layout.ts for the shape). Edit it for
  "move", "pin", "put X in the dock" requests; the home app re-reads it.
- Files: index.tsx (screen, drag and drop), layout.ts (layout.json rules),
  glance.tsx (date, alarm, now playing), menus.tsx (long-press menus, History),
  appList.tsx (every app, for Hatch's sheet: order, columns, icons, names),
  widgets.tsx (widget picker), settings.tsx (Home settings).
- Never remove `<AppList>` from index.tsx: it is the way to every app.
- Swipe up anywhere, or a tap on the field, brings up Hatch's sheet with what
  appList.tsx puts on it. Home decides the apps, their order, how many in a row
  (layout.json grid.columns), icon size, names and what touching one does. The
  sheet, its glass, its movement, the field and Enter are Hatch's.
- Before 2026-12-30 home had a drawer of its own (drawer.tsx, drawerMotion.ts,
  drawerPull.ts). What was changed there belongs in appList.tsx now.
- ui.json is Hatch's own look (the bar and the sheets: size, place, words,
  Changes as list or grid; and "status": the ring and dot on an app being
  changed or ready, the bar's line about it, and the notification). Hatch draws them and reads this file; see
  "Hatch's own look" in ../CLAUDE.md.
