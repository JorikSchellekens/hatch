// What backup and restore say (design/COPY.md, backup.*). Apart from backup.tsx so it can be tested.

export const WORDS = {
  title: 'Backup', // backup.title
  body: 'Your apps, their data, your home screen and automations, saved every night while the phone charges. Without it, they are only on this phone.', // backup.body
  on: 'Turn on backup', // backup.on
  off: 'Turn off', // backup.off
  offTitle: 'Turn off backup?', // backup.off.title
  offBody: 'New changes will only be on this phone. The backups you have stay where they are.', // backup.off.body
  now: 'Back up now', // backup.now
  running: 'Backing up', // backup.running
  last: (at: string) => `Last backup: ${at}`, // backup.last
  none: 'No backup yet', // backup.none
  checked: (at: string) => `Read back in full: ${at}`, // backup.checked
  missing: (n: number) => (n === 1 ? "1 file couldn't be read. It isn't in the backup." : `${n} files couldn't be read. They aren't in the backup.`), // backup.missing
  stale: (n: number) => (n === 1 ? '1 file was in use. The backup has an older version of it.' : `${n} files were in use. The backup has older versions of them.`), // backup.stale
  apart: (names: string[]) => `${names.join(', ')}: some of what ${names.length === 1 ? 'it keeps' : 'they keep'} can't be copied to another phone. It isn't in the backup.`, // backup.apart
  where: (place: string | null) => (place ? `In ${place}` : 'In the place you chose'), // backup.where
  change: 'Choose another place', // backup.change
  placeBody: 'Pick a place that is not only on this phone, so you still have it if the phone is lost.', // backup.place.body
  folder: 'A folder', // backup.folder
  folderTo: 'On this phone, a memory card, or a cloud app that shows up there.', // backup.folder.to
  folderFrom: 'The folder you chose, or the "Hatch backup" folder in it.', // backup.folder.from
  file: 'Google Drive or another cloud app', // backup.file
  fileTo: 'You save two files, one after the other. Hatch writes them in turn, so one is always whole.', // backup.file.to
  fileFrom: 'Open one of the two "Hatch backup" files.', // backup.file.from
  codeTitle: 'Keep this code', // backup.code.title
  codeBody: 'It opens your backup on a new phone. Keep it away from this phone: on paper, in a password app, or with someone you trust. If you lose both the phone and the code, nobody can open the backup, Hatch included.', // backup.code.body
  copy: 'Copy', // backup.code.copy
  copied: 'Copied', // backup.code.copied
  share: 'Send it to yourself', // backup.code.share
  shareText: (code: string) => `My Hatch recovery code: ${code}`, // backup.code.shareText
  kept: "I've kept it. Turn on", // backup.code.kept
  done: 'Done', // backup.code.done
  showCode: 'Show the code', // backup.code.show
  ok: 'OK', // backup.ok
  cancel: 'Not now', // backup.cancel
  close: 'Close', // backup.close

  restore: 'Restore from a backup', // backup.restore
  filesBody: 'Hatch keeps your apps in its own folder on the phone. Allow that first, then come back here.', // backup.restore.files
  filesButton: 'Allow', // backup.restore.files.button
  pickBody: 'Where is your backup?', // backup.restore.pick
  phones: 'Which phone do you want back?', // backup.restore.phones
  aPhone: 'A phone', // backup.restore.aPhone
  enterBody: (phone: string, at: string) => `${phone}, ${at}. Type the recovery code you kept when you turned on backup.`, // backup.restore.enter
  enterLabel: 'Recovery code', // backup.restore.label
  next: 'Next', // backup.restore.next
  apps: (n: number, theirs: number) => `${n === 1 ? '1 app' : `${n} apps`}${theirs ? `, ${theirs} from other people` : ''}`, // backup.restore.apps
  older: 'The newest backup is damaged. This is the one before it.', // backup.restore.older
  replaces: (n: number) => `${n ? `This phone already has ${n === 1 ? 'an app' : `${n} apps`} of yours. ` : ''}The backup takes the place of your home screen, your apps and what every app keeps: the ones that came with Hatch too, your shopping list for example. You can go back for 7 days.`, // backup.restore.replaces
  fresh: 'Your home screen, apps and what they keep come back. Apps ask again for what they may use, and you sign in to Claude again.', // backup.restore.fresh
  yours: 'Only restore a backup you made yourself.', // backup.restore.yours
  replace: 'Replace what is here', // backup.restore.replace
  go: 'Restore', // backup.restore.go
  working: (p: number) => `Getting your apps back${p > 0 ? `, ${Math.min(99, Math.floor(p * 100))}%` : ''}. Keep Hatch open. It starts again when it is done.`, // backup.restore.working
  restoreFailed: "The backup couldn't be put back. Everything is as it was.", // backup.restore.failed
  restored: (at: string, until: string) => `Your backup from ${at} is back. You can go back to what was here before until ${until}.`, // backup.restored
  waitsIn: 'Your backup is ready, but not in place yet. Everything is as it was.', // backup.waits.in
  waitsOut: "Hatch hasn't gone back to before yet. Everything is as the backup had it.", // backup.waits.out
  waitsAccess: 'Hatch needs access to its files for it. Allow it in Settings, What Hatch may do, then try again.', // backup.waits.access
  waitsRoom: "There isn't enough room on this phone for it. Free some up, then try again.", // backup.waits.room
  waitsRetry: 'Try again', // backup.waits.retry
  waitsCancel: "Don't do it", // backup.waits.cancel
  stays: "Hatch couldn't go back to before. Everything is as the backup had it.", // backup.stays
  lost: (names: string[]) => `Something else on this phone, a cleaner app for example, deleted files Hatch needed for it: ${names.join(', ')}.`, // backup.lost
  signOut: (apps: string[]) => `Hatch couldn't sign these apps out after the restore: ${apps.join(', ')}. It tries again when it next starts.`, // backup.signOut
  undo: 'Go back to before', // backup.undo
  undoTitle: 'Go back to before the restore?', // backup.undo.title
  undoBody: 'What you changed since then goes away. Hatch starts again.', // backup.undo.body
  copies: (mb: string, until: string) => `Copies of what was here before take ${mb}.${until ? ` The oldest goes by itself on ${until}, the others when they are 7 days old.` : ''}`, // backup.copies
  copiesDelete: 'Delete the copies', // backup.copies.delete
  copiesTitle: (mb: string) => `Delete ${mb} of copies?`, // backup.copies.title
  copiesBody: "You can't go back to before after this. What is on your phone now stays.", // backup.copies.body
  copiesOnly: (names: string[]) => (names.length === 1 ? `${names[0]} is only in the copies. It will be gone, with what it kept.` : `These apps are only in the copies: ${names.join(', ')}. They will be gone, with what they kept.`), // backup.copies.only
  copiesConfirm: 'Delete', // backup.copies.confirm
  copiesRoomWaits: (mb: string) => `Copies of what was here before take ${mb}. To delete them, tap Don't do it first.`, // backup.copies.room.waits
  copiesRoom: (mb: string) => `Copies of what was here before take ${mb}. You can delete them in Hatch's settings, Backup.`, // backup.copies.room
  waiting: 'Hatch joins these groups again as soon as someone in them has Hatch open. If nobody is left, start again with what you had.', // backup.waiting
  again: 'Start again', // backup.waiting.again
};

/** What the last backup is without, a line each. */
export const without = (s: { missing: number; older: number; apart: string[] }): string[] => [
  ...(s.missing ? [WORDS.missing(s.missing)] : []),
  ...(s.older ? [WORDS.stale(s.older)] : []),
  ...(s.apart.length ? [WORDS.apart(s.apart)] : []),
];

/** What went wrong, and what to do about it (codes: packages/bare/src/backup, BackupPlace.kt). */
export function failure(code: string, doing: 'backup' | 'restore' = 'backup', kind: 'folder' | 'file' | null = null): string {
  switch (code) {
    case 'NO_PLACE':
      return "Hatch can't reach that place. Check that it is there, or choose it again."; // backup.error.place
    case 'NO_SPACE':
      return 'The place you chose is full. Make room there, or choose another.'; // backup.error.full
    case 'UNREADABLE':
      return "Hatch couldn't read all of its files on this phone, so there is no new backup. The ones you have are still there."; // backup.error.unreadable
    case 'EMPTY':
      return 'Hatch found no apps on this phone, so it made no new backup. The ones you have are still there.'; // backup.error.empty
    case 'UNFINISHED':
      if (kind === 'file') return 'The last backup was stopped before it was done, and the next one starts over. Tap Back up now and keep Hatch open, or choose a folder: a backup there goes on where it stopped.'; // backup.error.unfinished.file
      return 'The last backup was stopped before it was done. Tap Back up now and keep Hatch open.'; // backup.error.unfinished
    case 'FEWER':
      return 'Something changed just now, so nothing was deleted. Look at the copies again.'; // backup.error.fewer
    case 'NOT_WRITTEN':
      return "The backup didn't arrive whole at that place. Try again, or choose another."; // backup.error.written
    case 'NO_ROOM':
      return "There isn't enough room on this phone. Free some up and try again. Nothing was changed."; // backup.error.room
    case 'SHORT':
      return 'That code is too short. It has 20 letters and numbers.'; // backup.error.short
    case 'TYPO':
      return "That code isn't right. Check each letter and number."; // backup.error.typo
    case 'WRONG_CODE':
      return 'That code belongs to another backup.'; // backup.error.wrong
    case 'NOT_ONE':
      return "There's no Hatch backup there."; // backup.error.none
    case 'NEWER':
      return 'That backup was made by a newer Hatch. Update Hatch, then try again.'; // backup.error.newer
    case 'CUT':
      return "That file isn't whole. Try the other of the two."; // backup.error.cut
    case 'DAMAGED':
    case 'MISSING':
      return 'That backup is damaged. Nothing was changed.'; // backup.error.damaged
    default:
      return doing === 'restore'
        ? "That didn't work. Nothing was changed. Try again." // backup.error.restore
        : "The last backup didn't work. Hatch tries again the next time the phone charges."; // backup.error.backup
  }
}

/** "820 KB", "25 MB", "1.4 GB", as Android counts. */
export function amount(bytes: number): string {
  const [n, unit] = bytes < 1e6 ? [Math.max(1, bytes / 1e3), 'KB'] : bytes < 1e9 ? [bytes / 1e6, 'MB'] : [bytes / 1e9, 'GB'];
  return `${unit === 'GB' ? Math.round(n * 10) / 10 : Math.round(n)} ${unit}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "12 Dec". */
export const day = (ms: number) => `${new Date(ms).getDate()} ${MONTHS[new Date(ms).getMonth()]}`;

/** "today, 03:10", "yesterday, 03:10", "12 Dec, 03:10", "12 Dec 2025, 03:10". */
export function when(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const n = new Date(now);
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86400000;
  const ago = day(n) - day(d);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (ago === 0) return `today, ${time}`;
  if (ago === 1) return `yesterday, ${time}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === n.getFullYear() ? '' : ` ${d.getFullYear()}`}, ${time}`;
}
