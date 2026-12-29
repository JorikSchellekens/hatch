# The mailbox

A small always-on server for Hatch groups and shared apps (SPEC 6.10). Hatch works without it; with it, a change or a
shared app arrives although its sender's phone is off.

- **Keeps** the sealed logs and files of groups, and shared apps, until the other phones fetched them.
- **Passes on** requests to join a group while nobody of the group is online. It cannot let anyone in itself.

It does nothing else. It is found through the public DHT, but is no node others can use: it answers handshakes for its own
key, keeps no records, passes no packets on and connects no two phones (`src/door.js`).

## Run it

It needs one UDP port that is open to the internet and a folder that stays. Behind a NAT, forward the port unchanged.
From the repository root:

```
docker compose -f packages/mailbox/compose.yaml up -d --build
docker logs hatch-mailbox      # "mailbox <64 characters>": its address
```

`compose.yaml` gives it a read-only disk but for `/data`, no capabilities, limits on memory, processor and processes, and
three small log files. The same commit always builds the same server: images by digest, packages by `bun.lock` (after a change
of packages: `packages/mailbox/lock.sh`).

It stops taking new things at `MAILBOX_TOTAL_MB`, and when the disk has less than `MAILBOX_FREE_MB` left. For a limit that
does not depend on it, give it a filesystem of its own:

```
truncate -s 24G /srv/mailbox.img && mkfs.ext4 -q /srv/mailbox.img
mkdir -p /srv/mailbox && mount -o loop,nodev,nosuid,noexec /srv/mailbox.img /srv/mailbox && chown 1000:1000 /srv/mailbox
MAILBOX_DATA=/srv/mailbox docker compose -f packages/mailbox/compose.yaml up -d --build
```

In Hatch: Home settings, Reaching friends, My own, paste the address. For everyone: `SERVER` in `GroupsEngine.kt`.
Keep `/data/seed` safe: it is the address. With it the server can move to another machine; without it every phone
needs a new address.

| Variable | Default | |
|---|---|---|
| `MAILBOX_DIR` | `/data` | where everything is kept |
| `MAILBOX_PORT` | 49737 | UDP |
| `MAILBOX_LOCAL` | off | 1: also hears private addresses, for a server at home that phones on the same Wi-Fi use |
| `MAILBOX_SEED` | made on first start | 64 hex characters, instead of `/data/seed` |
| `MAILBOX_HTTP_PORT`, `MAILBOX_HTTP_HOST` | 8080, 127.0.0.1 | `/health`, `/metrics` (Prometheus) |
| `MAILBOX_TOTAL_MB` | 20480 | everything stored |
| `MAILBOX_FREE_MB` | 512 | what the disk keeps free |
| `MAILBOX_DEVICE_MB` | 2048 | brought by one phone |
| `MAILBOX_SPACE_MB` | 1024 | one group or shared app |
| `MAILBOX_CORE_MB` | 256 | one log |
| `MAILBOX_TAKEN_MB_A_DAY` | 1024 | taken from one address |
| `MAILBOX_SENT_MB_A_DAY` | 8192 | sent to one address |
| `MAILBOX_IDLE_DAYS` | 60 | a group or app no phone asked about is deleted |

`docker stop` writes everything down first. A restart forgets nothing; phones connect again by themselves. When something
cannot be written it says so in the log and in `disk_trouble`, takes nothing new, goes on giving out what it has, and tries again.

## What it can see

- Every phone that connects: its IP address, when, how long and how much; its Hatch device key (a random number that
  stays the same, not a name).
- For each group or shared app: a random-looking number for it, which device keys take part, each log's public key, how
  long it is and when it grew, and who fetches what. So: who syncs with whom, when, and roughly how much.
- Who fetches a shared app and its updates, and whose app it is: as device keys and addresses.
- That some device key asked to join a group, and that it was answered.

It writes the numbers above to `/data/spaces/<number>/space.json`, except IP addresses, which it only holds in memory. No access log.

## What it can do, and what a phone notices

- It can keep something back, or lose it. A phone cannot tell that from a friend who wrote nothing, until the two phones meet
  directly or the friend says so. "Sent" in Hatch means that the server says it has the change.
- It cannot say that a friend has read a change. Each phone leaves a note with how far it has read the others, sealed for
  the group and signed with its device key; Hatch believes only those. The server can hold a note back or show an older one,
  and then the friend seems to be behind.
- It cannot say that somebody was taken out of a group: that too is in the maker's own signed note.

## What it cannot see

Names, the group's name, which app it is, records, files, the app's code, invites, links, and any key that opens them.
The owner's own records and paired devices never come here at all. It cannot add or change anything: every log is signed
by the phone that wrote it, and only a member's phone can let someone in.

## Who gets what

Only a phone that proves, on that connection, that it has the key of a group or the link of an app is given its logs. A log's
own key is not enough. When a group moves to new keys because somebody was removed, the phone that moved it names who is still
in it: nobody else is given anything of the old group from then on, or can add to it.

## Against abuse

Everything here is sealed, so the server cannot prove that something is Hatch's. It limits instead (`LIMITS` in
`src/server.js`): everything counts, with what it costs on the disk besides its bytes, so also empty logs, empty blocks, invites
and requests. There are limits for a log, a space, a phone, an address and everything together, because a phone's key costs
nothing to make. When it is full it says so and takes nothing new. What nobody asks about is deleted.

Every group and app has a folder of its own and is named after its key and its maker, so nobody can take a place that is
another's. A connection that sends too much or too long messages is closed.

It deletes a group or app when every phone has left it, 30 days after it ended or moved to new keys (time for the others
to hear so), or after `MAILBOX_IDLE_DAYS`. Turning the server off in Hatch takes that phone's shared apps off at once,
and its groups when nobody else in them uses the server.
