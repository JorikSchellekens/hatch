// Each app's own secrets and databases (design/PER_APP_STORES.md): two apps that pick the same name do
// not meet. The person's own apps share one React instance, so there this names the app; the native side
// (AppStores.kt) puts the name in its place, and lets an app from someone else use nothing but its own.
import { createElement } from 'react';

const extend = (real: any, more: object) => Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(real), ...Object.getOwnPropertyDescriptors(more) }) as any;

/** The options each call takes last, now with the app's name in them. */
const OPTIONS_AT = { getItem: 1, getItemAsync: 1, deleteItemAsync: 1, setItem: 2, setItemAsync: 2 };

export function ownSecrets(appId: string, real: any): any {
  const calls = Object.entries(OPTIONS_AT).map(([name, at]) => [
    name,
    (...args: unknown[]) => real[name](...Array.from({ length: at }, (_, i) => args[i]), { ...(args[at] as object), hatchApp: appId }),
  ]);
  return extend(real, Object.fromEntries(calls));
}

/** Where the folder goes in each call that opens, removes or fills a database by name. */
const FOLDER_AT = { openDatabaseAsync: 2, openDatabaseSync: 2, deleteDatabaseAsync: 1, deleteDatabaseSync: 1, importDatabaseFromAssetAsync: 2 };

export function ownDatabases(appId: string, real: any): any {
  const own = `stores/${appId}/SQLite`;
  const bare = (dir: string) => dir.replace(/^file:\/\//, '').replace(/\/+$/, '');
  /** The folder every app once shared is now the app's own, also for an app that spells it out. */
  const folder = (dir: unknown) => (typeof dir !== 'string' || bare(dir) === bare(real.defaultDatabaseDirectory ?? '') ? own : dir);
  const calls = Object.entries(FOLDER_AT).map(([name, at]) => [
    name,
    (...args: unknown[]) => real[name](...Array.from({ length: at }, (_, i) => args[i]), folder(args[at])),
  ]);
  return extend(real, {
    ...Object.fromEntries(calls),
    defaultDatabaseDirectory: own,
    SQLiteProvider: (props: any) => createElement(real.SQLiteProvider, { ...props, directory: folder(props.directory) }),
  });
}
