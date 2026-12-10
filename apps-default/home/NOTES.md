# Home

- The home screen. Runs in its own instance in the HOME activity, over the wallpaper.
- Where things sit is in layout.json (see layout.ts for the shape). Edit it for
  "move", "pin", "put X in the dock" requests; the home app re-reads it.
- Files: index.tsx (screen, drag and drop), layout.ts (layout.json rules),
  glance.tsx (date, alarm, now playing), menus.tsx (long-press menus, History),
  drawer.tsx (the A-Z drawer: list, scrubber, pull down to close; letterScrub.ts
  is the scrubber's maths),
  widgets.tsx (widget picker), settings.tsx (Home settings).
- Never remove the drawer (swipe up, or typing in the Hatch bar) or the ability
  to open apps.
- The drawer opens from anywhere on home: `useSwipeArea(onSwipeUp)` is spread on
  the home surface, and drawerMotion.ts holds the curve, flick speed and snap
  point. Keep both when changing the layout of the screen.
- The drawer's search field (2026-12-09, SearchField in drawer.tsx) works like
  the Hatch bar: opening the drawer focuses it with the keyboard up; apps
  filter as you type, with the Ask/Make row under the results; Enter opens the
  best app match or else sends the words to Hatch (L.ask / L.make). Dragging
  the list puts the keyboard away so the whole drawer shows; closing the
  drawer clears it. One search at a time: while the person types in the Hatch
  bar the field is hidden, and it never takes focus when typing in the bar
  opened the drawer (that closed the bar mid-word). index.tsx keeps the two
  texts apart (`typed` and `barQuery`; `query = typed || barQuery`). The
  Hatch bar itself cannot be moved or focused from home, hence the field.
- While the drawer is open, home calls `useHatchBarAside(drawerOpen)` (kit), so
  the bar's idle "Ask Hatch" pill fades away and the drawer's field is the only
  search on screen; the bar comes back when the drawer closes.
- The drawer closes by dragging its handle, or dragging the list down once it
  is at its top (owner 2026-12-06). drawerPull.ts decides when a pull starts,
  drawerMotion.ts how it moves and settles; drawerGesture.test.ts in the Hatch
  repo checks both.
- ui.json is Hatch's own look (the bar and the sheets: size, place, words,
  Changes as list or grid; and "status": the ring and dot on an app being
  changed or ready, the bar's line about it, and the notification). Hatch draws them and reads this file; see
  "Hatch's own look" in ../CLAUDE.md.
