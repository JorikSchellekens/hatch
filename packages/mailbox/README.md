# The mailbox

A small always-on server for Hatch groups and shared apps (SPEC 6.10). Hatch works without it; with it, a change or a
shared app arrives although its sender's phone is off, and two phones that cannot find a way to each other meet here.

- **Keeps** the sealed logs and files of groups, and shared apps, until the other phones fetched them.
- **Relays** for two phones whose networks let neither reach the other, when at least one of them keeps something here.
- **Passes on** requests to join a group while nobody of the group is online. It cannot let anyone in itself.

## Run it

It needs one UDP port that is open to the internet and a folder that stays. Behind a NAT, forward the port unchanged.

```
docker build -f packages/mailbox/Dockerfile -t hatch-mailbox .
docker run -d --name hatch-mailbox --restart unless-stopped --network host -v hatch-mailbox:/data hatch-mailbox
docker logs hatch-mailbox      # "mailbox <64 characters>": its address
```

In Hatch: Home settings, Reaching friends, My own, paste the address. For everyone: `SERVER` in `GroupsEngine.kt`.
Keep `/data/seed` safe: it is the address. With it the server can move to another machine; without it every phone
needs a new address.

| Variable | Default | |
|---|---|---|
| `MAILBOX_DIR` | `/data` | where everything is kept |
| `MAILBOX_PORT` | 49737 | UDP |
| `MAILBOX_SEED` | made on first start | 64 hex characters, instead of `/data/seed` |
| `MAILBOX_HTTP_PORT`, `MAILBOX_HTTP_HOST` | 8080, 127.0.0.1 | `/health`, `/metrics` (Prometheus) |
| `MAILBOX_TOTAL_MB` | 20480 | everything stored |
| `MAILBOX_DEVICE_MB` | 2048 | brought by one phone |
| `MAILBOX_SPACE_MB` | 1024 | one group or shared app |
| `MAILBOX_CORE_MB` | 256 | one log |
| `MAILBOX_RELAY_MB_A_DAY` | 2048 | relayed for one phone |
| `MAILBOX_SENT_MB_A_DAY` | 8192 | sent to one address |
| `MAILBOX_IDLE_DAYS` | 60 | a group or app no phone asked about is deleted |

`docker stop` writes everything down first. A restart forgets nothing; phones connect again by themselves.

## What it can see

- Every phone that connects: its IP address, when, how long and how much; its Hatch device key (a random number that
  stays the same, not a name).
- For each group or shared app: a random-looking number for it, which device keys take part, each log's public key, how
  long it is and when it grew, which phone has read how far. So: who is in touch with whom, when, and roughly how much.
- That some device key asked to join a group, and that it was answered.
- When relaying: which two phones, when, how much.

It writes the numbers above to `/data/state.json`, except IP addresses, which it only holds in memory. No access log.

## What it cannot see

Names, the group's name, which app it is, records, files, the app's code, invites, links, and any key that opens them.
The owner's own records and paired devices never come here at all. It cannot add or change anything: every log is signed
by the phone that wrote it, and only a member's phone can let someone in.

## Against abuse

Everything here is sealed, so the server cannot prove that something is Hatch's. It limits instead: every log belongs to
a group or share whose key signed for it, the table above bounds each, there are caps on connections, relayed pairs,
invites and requests, when it is full it says so and takes nothing new, and what nobody asks about is deleted. Two phones
it does not know are not relayed.

It deletes a group or app when every phone has left it, 30 days after it ended or moved to new keys (time for the others
to hear so), or after `MAILBOX_IDLE_DAYS`. Turning the server off in Hatch takes that phone's shared apps off at once,
and its groups when nobody else in them uses the server.
