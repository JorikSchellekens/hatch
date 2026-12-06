# Weekend (what-s)

- Purpose: show the person's calendar for Saturday and Sunday of this weekend.
- If today is Saturday or Sunday, shows the current weekend; otherwise the coming one.
- Reads events with hatch.calendar.events (read only). No saved data, no keys.
- Two sections (Saturday, Sunday); empty day shows "Nothing planned. A free day."
- Refresh button in the top bar. Calm message + Try again if calendar access is refused.
- Action `weekendPlans` ("what's on this weekend"): one line summary per day, for the bar and automations.
