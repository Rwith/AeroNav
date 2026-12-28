// AeroNav antenna tracker — wiring and starting values.
// Pins are set here; everything else can be changed on the tracker's web page and is kept across restarts.
#pragma once

// ── Wiring (ESP32-S3) ────────────────────────────────────────────────────────
#define PIN_PAN_SERVO    4    // pan servo signal (360° continuous, or a 180°/270° position servo)
#define PIN_TILT_SERVO   5    // tilt servo signal
#define PIN_I2C_SDA      8    // compass
#define PIN_I2C_SCL      9
#define PIN_GPS_RX      18    // ESP32 receives here  ← GPS TX
#define PIN_GPS_TX      17    // ESP32 sends here     → GPS RX (not needed for NMEA)

// ── Network ──────────────────────────────────────────────────────────────────
#define TRK_UDP_PORT    14560          // AeroNav sends the plane's position here
#define TRK_AP_SSID     "AeroNav-Tracker"   // its own Wi-Fi when it can't join yours
#define TRK_AP_PASS     "aeronav123"
#define TRK_HOSTNAME    "tracker"      // http://tracker.local

// ── Starting values (all adjustable on the web page) ─────────────────────────
#define DEF_DECLINATION   11.0f   // degrees east; ~+11° on the Sunshine Coast
#define DEF_MAST_HEIGHT    1.5f   // antenna height above the ground at home, m
#define DEF_PAN_TYPE       0      // 0 = 360° continuous-rotation pan, 1 = 180°/270° position servo
#define DEF_PAN_MID     1500      // pan pulse that stops a 360° servo / centres a position servo, µs
#define DEF_PAN_DEAD      40      // ± µs around the middle where it doesn't turn yet
#define DEF_PAN_US_PER_DPS 1.2f   // µs of pulse per °/s of turn (calibration measures it)
#define DEF_PAN_MAX_US   350      // furthest from the middle it will ever go
#define DEF_PAN_MAX_RATE  90.0f   // fastest the pan will be asked to turn, °/s
#define DEF_PAN_ACCEL    360.0f   // how quickly it speeds up / slows down, °/s²
#define DEF_PAN_KP         2.0f   // turns pointing error (°) into extra speed (°/s per °)
#define DEF_PAN_TRAVEL   180.0f   // position servo: degrees from one end to the other
#define DEF_PAN_US_PER_DEG 11.11f // position servo: µs of pulse per degree (500–2500 µs over 180°)
#define DEF_TILT_US_0   1000      // tilt pulse with the antenna level (0°)
#define DEF_TILT_US_90  2000      // tilt pulse with the antenna straight up (90°)
#define DEF_TILT_MAX      90.0f   // highest tilt allowed, °
#define DEF_TILT_MAX_RATE 60.0f   // °/s
#define DEF_TILT_ACCEL   360.0f   // °/s²
#define DEF_MIN_DIST      10.0f   // closer than this the pan holds still (overhead jitter), m
#define DEF_CABLE_TURNS    0.0f   // 0 = slip ring (turns forever); else turns allowed each way
