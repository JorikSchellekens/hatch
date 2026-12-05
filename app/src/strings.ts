// User-facing strings. Keys and text come from design/COPY.md where a key
// exists; entries marked PLACEHOLDER have no COPY.md key yet.
export const S = {
  crashTitle: (name: string) => `${name} hit a snag`, // crash.title
  crashBody: 'Let Claude take a look and fix it.', // crash.bodyNoUndo
  crashClose: 'Close', // crash.close
  retry: 'Try again', // onboarding.setup.retry
  homeTitle: 'Your apps', // PLACEHOLDER
  homeBody: 'All your apps are here, plus the ones you make.', // onboarding.home.body
  filesTitle: 'A few permissions', // onboarding.perms.title
  filesBody: 'Files: so Hatch can keep your apps on this phone', // onboarding.perms.files
  filesButton: 'Allow', // PLACEHOLDER
  emptyApps: 'Nothing made yet. Ask for something below.', // sheet.home.recentEmpty
};
