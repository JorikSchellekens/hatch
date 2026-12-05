# Home

- The home screen. Runs in its own instance in the HOME activity, over the wallpaper.
- Where things sit is in layout.json (see layout.ts for the shape). Edit it for
  "move", "pin", "put X in the dock" requests; the home app re-reads it.
- Files: index.tsx (screen, drag and drop), layout.ts (layout.json rules),
  glance.tsx (date, alarm, now playing), menus.tsx (long-press menus, History),
  widgets.tsx (widget picker), settings.tsx (Home settings).
- Never remove the drawer (swipe up, or typing in the Hatch bar) or the ability
  to open apps.
