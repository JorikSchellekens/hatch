# Automations

Every app's automations (rules, SPEC 6.9) in one place, grouped by the app they
belong to. Built only on the public API: `hatch.automations` and `useRules`.

- A card per rule: name, when it runs, the last run and why (or the next time).
  Tap it for Run now, Allow (when it waits for a permission) and the last 5 runs.
- The switch turns a rule off or on (native, works with the engine stopped).
- Places: "Save where I am" names the current location for place rules.
- A setup card lists Android settings the rules need (`needs()`), each with a
  button that shows the owner the switch (`openSettings`). Hatch never turns
  them on itself.
- Rules said in the bar on home are stored in this app's `rules.json`. That
  file is the owner's data: Hatch updates never replace it.
