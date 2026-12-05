# BLE Scanner

Example for hatch.ble (SPEC 7, acceptance 13).

- Find devices: scan, list by signal strength (Hatch test devices first), tap
  one to connect, list services, tap a readable characteristic to read it,
  Live to subscribe.
- Be a test device: GATT server with the Hatch test service
  (a7c3e1d0-5b2f-4e8a-9c61-3f0d2b7e4a10): Greeting (...4a11, read and write)
  and Counter (...4a12, read and notify, +1 every second). Advertises the
  service, connectable, with the phone's Bluetooth name when it fits.
- Say hi (on the scanner, when connected to a test device) writes to Greeting;
  the test device shows it as "Last message".
