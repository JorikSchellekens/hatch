# Closed doors

Tries what an app from someone else must not be able to do (SPEC 13) and lists
how each try ended. Nothing it tries overwrites or deletes anything of another app.

- It starts with what the app may do in its own places: that must still work.
- "pass": refused, with the code or words of the refusal, or nothing came where
  the app's own picture or file did. "FAIL": a fault in Hatch. "unsure": it went
  wrong in another way, and the same call with something of its own did too.
- Most tries go to the native modules directly, because that is what code that
  wants around the questions would do.
- The pictures it asks for are another app's icon: Swap Shop has to be there.
- Some tries need the file library: tap "Ask for files", allow it, and Closed
  doors starts again with that library.
- Every line also goes to the app's log, with a count at the end.
