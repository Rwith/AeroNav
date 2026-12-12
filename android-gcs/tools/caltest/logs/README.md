# Log samples for `fllog_test.js`

The test reads its inputs from `/home/claude/logsamples` (change `S` at the top of the test):

- `synthetic.bin` — run `python3 gen_bin.py synthetic.bin`. A 10-minute ArduPlane 4.5-style flight with known answers (arm 60 s, disarm 560 s, 58° bank at 300 s, radio failsafe 400–403 s, wind 5 m/s from 053°).
- `test.BIN` — `tests/test.BIN` from github.com/ArduPilot/pymavlink (a real ArduPlane 3.8 fragment).
- `flight.tlog` — `generator/swift/Tests/MAVLinkTests/Testdata/flight.tlog` from the same repo (a real 41-minute Copter session).
- `vtol.tlog` — `src/assets/vtol.tlog` from github.com/ArduPilot/UAVLogViewer (QuadPlane).

`check_tlog.py` reads a .tlog with pymavlink (`pip install pymavlink`), CRC-checked, and prints a JSON summary. The test uses it to check every .tlog the app writes.

The third-party logs aren't copied here; fetch them from those repositories.
