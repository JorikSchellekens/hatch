# Closed doors

Tries what an app from someone else must not be able to do (SPEC 13) and lists
how each try was refused. Nothing it tries overwrites or deletes anything.

- It goes to the native modules directly, not through the libraries, because
  that is what code that wants around the questions would do.
- "Closed" shows the code of the refusal. "OPEN" is a fault in Hatch. "Not tried"
  needs the file library first: tap "Ask for files", allow it, and Closed doors
  starts again with that library.
- Every line also goes to the app's log.
