# Home

- The home screen. Runs in its own instance in the HOME activity, over the wallpaper.
- Where things sit is in layout.json (see layout.ts for the shape). Edit it for
  "move", "pin", "put X in the dock" requests; the home app re-reads it.
- Files: index.tsx (screen, drag and drop), layout.ts (layout.json rules),
  glance.tsx (date, alarm, now playing), menus.tsx (long-press menus, History),
  appList.tsx (every app, for Hatch's sheet: order, columns, icons, names),
  moves.ts (dragging, folders, undo), line.ts (the one line under the date),
  widgets.tsx (widget picker). Settings are Hatch's: home says what can be set
  with `<HomeLook>` in index.tsx, and does it.
- Never remove `<AppList>` from index.tsx: it is the way to every app.
- Swipe up anywhere, or a tap on the field, brings up Hatch's sheet with what
  appList.tsx puts on it. Home decides the apps, their order, how many in a row
  (layout.json grid.columns), icon size, names and what touching one does. The
  sheet, its glass, its movement, the field and Enter are Hatch's.
- ui.json is Hatch's own look (the bar and the sheets: size, place, words,
  Changes as list or grid; and "status": the ring and dot on an app being
  changed or ready, the bar's line about it, and the notification). Hatch draws them and reads this file; see
  "Hatch's own look" in ../CLAUDE.md.

## Where things went

Home had a drawer and settings of its own until 2026-12-30. A change made there goes here now:

- The list of apps (drawer.tsx, `<HomeDrawer>` in index.tsx). Order, which apps, names, how an icon looks in it:
  appList.tsx. How many in a row and icon size: layout.json `grid.columns` and `grid.iconSize`, which home's grid
  shares. Only in the list: `columns` and `iconSize` of `<AppSheet>` in appList.tsx. What the letters at the edge go
  by, or no letters: `letterOf` there. What holding or dragging an app does: `listHandlers` in index.tsx.
- How the drawer opened, moved and closed, its handle, its background, its search field (drawerMotion.ts,
  drawerPull.ts, letterScrub.ts): Hatch's sheet does that now, for every home. There is no place for such a change:
  leave it out and say so.
- Colours and words of the field: ui.json `bar`.
- settings.tsx: Hatch's settings have those lines. A setting the person added stays as a screen of its own, opened
  from a row in menus.tsx.
- Long-press menus (menus.tsx): a menu is a list of rows now, drawn by Hatch. A row the person added is one more row.
- The date and what stood under it (glance.tsx): glance.tsx still; what the line says is chosen in line.ts.
