# UDP Ping

Example for hatch.net (SPEC 7). Two phones on the same Wi-Fi ping each other.

- UDP port 45454, multicast group 239.255.72.80. Pings also go to
  255.255.255.255 because some routers drop multicast between Wi-Fi clients.
- Pong goes straight back to the sender's address and port. The round trip is
  measured on the sender's own clock (Date.now() now minus the echoed send time).
- Each app session has a random id so a phone ignores its own pings.
