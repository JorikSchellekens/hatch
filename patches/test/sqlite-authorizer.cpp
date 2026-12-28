// The statements an app's database refuses (patches/expo-sqlite, NativeDatabaseBinding.cpp), against the
// very SQLite the app is built with. Run: bun run test:sqlite (needs clang; works in the folder it is started in).
#include "HatchAuthorizer.h"

#include <cstdio>
#include <initializer_list>
#include <unistd.h>

static int bad = 0;

static void expect(sqlite3 *db, const char *sql, bool allowed) {
  char *error = nullptr;
  int ret = exsqlite3_exec(db, sql, nullptr, nullptr, &error);
  bool right = (ret == SQLITE_OK) == allowed;
  printf("%s %-70s %s\n", right ? "ok  " : "FAIL", sql, error ? error : "ran");
  exsqlite3_free(error);
  if (!right) bad++;
}

static void check(bool right, const char *what) {
  printf("%s %s\n", right ? "ok  " : "FAIL", what);
  if (!right) bad++;
}

int main() {
  sqlite3 *other;
  exsqlite3_open("other.db", &other);
  exsqlite3_exec(other, "create table s(x); insert into s values('theirs')", nullptr, nullptr, nullptr);
  exsqlite3_close(other);

  sqlite3 *db;
  exsqlite3_open("own.db", &db);
  hatchGuard(db);
  for (const char *sql : {"create table t(x); insert into t values(1)", "PRAGMA journal_mode = WAL", "VACUUM", "ATTACH ':memory:' AS m",
                          "DETACH m", "PRAGMA table_info(t)", "PRAGMA user_version = 3", "select upper(x) from t", "PRAGMA journal_mode = DELETE"})
    expect(db, sql, true);
  for (const char *sql : {"ATTACH 'other.db' AS o", "ATTACH './other.db' AS o", "ATTACH \"other.db\" AS o", "ATTACH other AS o",
                          "ATTACH 'other' || '.db' AS o", "ATTACH (select 'other.db') AS o", "ATTACH 'file:other.db?mode=ro' AS o",
                          "VACUUM INTO 'copy.db'", "VACUUM main INTO 'copy' || '.db'", "PRAGMA temp_store_directory = '/tmp'",
                          "PRAGMA main.Temp_Store_Directory('/tmp')", "select load_extension('x')"})
    expect(db, sql, false);
  expect(db, "create trigger g after insert on t begin select load_extension('x'); end", true);
  expect(db, "insert into t values(2)", false);
  expect(db, "drop trigger g", true);

  exsqlite3_stmt *bound = nullptr;
  check(exsqlite3_prepare_v2(db, "ATTACH ? AS o", -1, &bound, nullptr) != SQLITE_OK, "a name given later is refused");
  check(access("copy.db", F_OK) != 0, "nothing was written beside the database");

  sqlite3_int64 size = 0;
  unsigned char *bytes = exsqlite3_serialize(db, "main", &size, 0);
  sqlite3 *copy;
  exsqlite3_open(":memory:", &copy);
  hatchGuard(copy);
  check(hatchDeserialize(copy, "main", bytes, size, SQLITE_DESERIALIZE_RESIZEABLE | SQLITE_DESERIALIZE_FREEONCLOSE) == SQLITE_OK,
        "a database can be loaded from bytes");
  expect(copy, "insert into t select x from t", true);
  expect(copy, "ATTACH 'other.db' AS o", false);
  return bad ? 1 : 0;
}
