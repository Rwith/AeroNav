// Magnetometer: QMC5883L (0x0D), HMC5883L (0x1E) or QMC5883P (0x2C), found automatically.
#pragma once
#include <Wire.h>

class Compass {
 public:
  const char* name = "none";
  bool begin() {
    if (probe(0x0D) && readReg(0x0D, 0x0D) == 0xFF) {             // QMC5883L chip id
      addr = 0x0D; kind = QMC; name = "QMC5883L";
      writeReg(0x0B, 0x01); writeReg(0x09, 0x1D);                   // continuous, 200 Hz, 8 G, OSR 512
      return true;
    }
    if (probe(0x1E) && readReg(0x1E, 0x0A) == 'H') {                // HMC5883L 'H43'
      addr = 0x1E; kind = HMC; name = "HMC5883L";
      writeReg(0x00, 0x78); writeReg(0x01, 0x20); writeReg(0x02, 0x00);   // 8 avg 75 Hz, ±1.3 G, continuous
      return true;
    }
    if (probe(0x2C) && readReg(0x2C, 0x00) == 0x80) {               // QMC5883P chip id
      addr = 0x2C; kind = QMCP; name = "QMC5883P";
      writeReg(0x29, 0x06); writeReg(0x0B, 0x08); writeReg(0x0A, 0xCD);   // axis signs, 8 G set/reset, continuous 200 Hz
      return true;
    }
    return false;
  }
  bool read(float& x, float& y, float& z) {
    if (!kind) return false;
    uint8_t b[6]; int16_t a, c, d;
    if (kind == QMC) { if (!readN(0x00, b, 6)) return false; a = b[0] | b[1] << 8; c = b[2] | b[3] << 8; d = b[4] | b[5] << 8; x = a; y = c; z = d; }
    else if (kind == QMCP) { if (!readN(0x01, b, 6)) return false; a = b[0] | b[1] << 8; c = b[2] | b[3] << 8; d = b[4] | b[5] << 8; x = a; y = c; z = d; }
    else { if (!readN(0x03, b, 6)) return false; a = b[0] << 8 | b[1]; d = b[2] << 8 | b[3]; c = b[4] << 8 | b[5]; x = a; y = c; z = d; }   // HMC: X, Z, Y
    return true;
  }
 private:
  enum { NONE = 0, QMC, HMC, QMCP } ;
  int kind = NONE; uint8_t addr = 0;
  bool probe(uint8_t a) { Wire.beginTransmission(a); return Wire.endTransmission() == 0; }
  uint8_t readReg(uint8_t a, uint8_t r) { Wire.beginTransmission(a); Wire.write(r); if (Wire.endTransmission(false)) return 0; Wire.requestFrom(a, (uint8_t)1); return Wire.available() ? Wire.read() : 0; }
  void writeReg(uint8_t r, uint8_t v) { Wire.beginTransmission(addr); Wire.write(r); Wire.write(v); Wire.endTransmission(); }
  bool readN(uint8_t r, uint8_t* b, int n) {
    Wire.beginTransmission(addr); Wire.write(r); if (Wire.endTransmission(false)) return false;
    if (Wire.requestFrom(addr, (uint8_t)n) != n) return false;
    for (int i = 0; i < n; i++) b[i] = Wire.read();
    return true;
  }
};
