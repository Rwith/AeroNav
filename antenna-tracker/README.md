# AeroNav antenna tracker (ESP32-S3)

Points your antenna at the plane. AeroNav sends the plane's position over Wi-Fi 10 times a second,
already smoothed between the real updates (curved through turns). The tracker then glides there with a
speed and acceleration limit, so it doesn't jerk.

- **Pan:** either a 360° (continuous-rotation) servo steered by the compass, or a 180°/270° position servo (the pulse sets the angle). See [Position pan servo](#position-pan-servo-180--270).
- **Tilt:** an ordinary servo.
- **Sensors:** compass (QMC5883L, HMC5883L or QMC5883P, found automatically) and a GPS (NMEA at any speed).
- **Setup:** a web page on the tracker, with status, settings, calibration and test buttons.

## Wiring

| ESP32-S3 pin | Goes to |
|---|---|
| GPIO 4 | Pan servo signal (360° or 180°/270°) |
| GPIO 5 | Tilt servo signal |
| GPIO 8 | Compass SDA |
| GPIO 9 | Compass SCL |
| GPIO 18 | GPS **TX** |
| GPIO 17 | GPS RX (optional) |
| GND | All grounds together |

Change the pins in `AeroNavTracker/config.h`.

- **Power the servos from their own 5–6 V supply (BEC)**, not from the ESP32. Join the grounds.
- **The compass goes on the part that turns:**
  - level, with its arrow (X) along the antenna;
  - at least 10 cm from the servo motor, the slip ring and anything steel.
  
  A combined GPS + compass module on a short mast on the pan head is ideal.

## Flashing

- **Ready-made:** flash `AeroNavTracker_esp32s3.factory.bin` at address **0x0**. Use the
  [ESP web flasher](https://espressif.github.io/esptool-js/), or
  `esptool.py --chip esp32s3 write_flash 0x0 AeroNavTracker_esp32s3.factory.bin`.
- **PlatformIO:** `pio run -t upload` in this folder.
- **Arduino IDE:**
  1. Open `AeroNavTracker/AeroNavTracker.ino`.
  2. Board "ESP32S3 Dev Module", **esp32 core 3.0 or newer**.
  3. Set "USB CDC On Boot" to Enabled.

## First setup

1. **Join the tracker's Wi-Fi:** on your phone, join **AeroNav-Tracker** (password `aeronav123`) and open **http://192.168.4.1**.
2. **Point it at your Wi-Fi:** under Setup, enter the Wi-Fi your phone uses with AeroNav (your phone's hotspot, or the ELRS backpack's network). Save. The tracker joins it.
3. **Find it again** on that network at **http://tracker.local**. If that doesn't open, use its IP: your phone's hotspot screen lists it, and so does the serial monitor.
4. **Choose the pan servo** under Setup → Pan servo, and Save. **Do this before tracking:** a 360° servo setting sends speed pulses, which a 180° servo reads as angles.
5. **Calibrate compass & pan speed:** about 40 s. It turns slowly once each way to calibrate the compass, then measures how fast the pan servo turns. Do it at the field, away from cars and steel.
6. **Check north:** press **Point north** and check with a phone compass.
   - **Exactly backwards, or the wrong way round:** tick **Compass mirrored** and calibrate again.
   - **Off by a fixed amount:** set **Compass turned by**.
7. **Tilt:** press **Tilt 45°**. Adjust **Tilt pulse level** and **Tilt pulse straight up** until 0° is level and 90° is straight up.
8. **In AeroNav:** turn on Settings → **Antenna tracker**. Leave the address blank to reach it anywhere on the Wi-Fi, or type its IP.

**Where the tracker is:** it uses its own GPS once it has 6 or more satellites. Until then it uses the
plane's home position, so set it up at the launch point.

**Heights:** they're measured from home, minus "Antenna height".

## Status light (boards with an RGB LED)

- **Green:** tracking.
- **Blue:** waiting for AeroNav.
- **Red, blinking:** no Wi-Fi.
- **Purple:** calibrating or testing.

## Tuning

- **Pan smoothness (°/s²):** lower is smoother but slower to catch up.
- **Fastest pan (°/s):** the top turning speed.
- **Hold pan when closer than (m):** stops it spinning when the plane passes overhead.
- **Cable turns each way:** 0 for a slip ring. With a cable stop, set the number of turns, and power it on with the cable untwisted.

## Tests

`test/host_test.cpp` runs on a PC: `g++ -std=c++17 -O2 test/host_test.cpp -o t && ./t`. It checks:

- AeroNav's MAVLink frames;
- NMEA parsing;
- the pointing maths and cable-stop logic;
- a closed-loop simulation of a 360° servo with a noisy compass following a plane circling 150 m out.

In that simulation it holds 0.2° RMS (0.5° worst), and a sudden 120° change settles in 2 s with under 1° overshoot. Sitting still with ±1.5° of compass noise, it makes at most one small nudge in 30 s; the first version flipped direction 582 times.

**Whole-firmware simulator:** `test/sim` runs the real `AeroNavTracker.ino` on a PC against a simulated servo, compass, web page and plane:

    cd test/sim && g++ -O2 -std=c++17 -I. -I../../AeroNavTracker -DINO='"../../AeroNavTracker/AeroNavTracker.ino"' sim_test.cpp -o sim_test && ./sim_test

`wifi_test.cpp` builds the same way and covers joining Wi-Fi.

## Wi-Fi

- **Find networks** on the page lists what the tracker can see. Tap one, type its password, Save. If it can't join, the page says why.
- **ExpressLRS backpack:** its name is `ExpressLRS TX Backpack` in update mode and has a space and 6 extra characters in MAVLink mode. If you save the short name, the tracker also accepts the long one when only one backpack is about. Password: normally `expresslrs`.
- **On the backpack's Wi-Fi, `tracker.local` can open the ExpressLRS page,** as the backpack answers every name. Use the tracker's number address: the page shows it when the tracker joins.

The ESP32 has one radio for both joining your Wi-Fi and running its own. While it searches for your
network it hops channels, which can knock a phone off its own Wi-Fi. So the tracker:

- **retries your Wi-Fi itself** every 15–30 s, and never while a phone is on its own Wi-Fi;
- **brings up its own Wi-Fi** (channel 6) whenever yours has been missing for 15 s;
- **turns its own Wi-Fi off** once yours has been working for a minute and nobody is connected to it.

The page shows signal strength, how often and why Wi-Fi dropped, and why the tracker last restarted.
"Brownout" means the power dipped: power the servos from their own BEC.

## Pan twitching

A 360° servo only moves once the pulse is past its dead band, so each correction is a small jump. The pan therefore:

- **rests** until it's more than 5° off, or the plane is moving, then drives until it's within 2.5°;
- **eases the pulse in**, so it doesn't jolt;
- **stops completely** when there's nothing to track.

The page shows the compass **wobble** while resting: under ±1° is good, and over ±2° means something near the compass is disturbing it. For the smoothest pan, use a servo that knows its position (e.g. Feetech STS3215) or a stepper with a TMC2209 driver.

## Position pan servo (180° / 270°)

With **Pan servo → 180°/270°**, the pulse width sets the pan angle and the servo holds it by itself.
There's no compass loop, so no hunting or twitching. The compass is only used to learn which way the
middle of the pan's travel faces.

**Setup**

1. **Pan middle pulse:** the pulse that centres the servo (usually 1500 µs).
2. **Pan travel:** degrees end to end (180 or 270).
3. **Test pan servo:** swings the pan each way. It needs no compass, GPS or plane, so if nothing moves it's the wiring or power.
4. **Calibrate compass:** press it, then turn the whole tracker slowly round once by hand until the page says to put it down.
   Leave it still: it moves the pan ±40° to find which way the servo turns and how many µs per degree.
5. **Face the tracker towards where you fly.** The middle of the pan should point at the middle of the flying area.

**Settings**

- **Compass on the base:** tick it if the compass doesn't turn with the pan. Calibration then skips the servo check, so set **Pan reversed** and **Pan µs per degree** yourself.
- **Middle of the pan faces:** type a direction (° true) to work without a compass, e.g. measured with a phone. Leave it blank to use the compass.
  - While the pan is still, the compass keeps correcting this slowly, so it catches up if the tripod gets bumped.
- **Flip over the top:** for a plane behind the tracker, the pan turns the other way and the tilt goes past straight up, to as far as 180°.
  - Needs a tilt servo that reaches 180°: **Tilt pulse level** + 2 × (straight up − level) must be within 500–2500 µs.
  - The compass must be on the pan part, not on the tilting antenna.
  - Without flip-over, a plane behind waits at the nearest end and the page says it's out of reach.
