import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeDevicePayload,
  normalizeISpindelPayload,
  normalizeRaptPillPayload,
  normalizeTiltPayload,
  parseTiltIBeaconManufacturerData,
} from "./device-adapters";

test("device-adapters: Tilt normaliza temperatura °F -> °C e aplica calibração", () => {
  const res = normalizeTiltPayload(
    { Color: "red", SG: 1.048, Temp: 68, RSSI: -62, timestamp: "2026-11-27T12:00:00.000Z" },
    { gravityOffset: 0.002, tempOffsetC: -0.5 },
  );
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.reading.deviceKind, "tilt");
    assert.equal(res.reading.identifier, "Red");
    assert.equal(res.reading.gravity, 1.05);
    assert.equal(res.reading.temperatureC, 19.5);
    assert.equal(res.reading.rssi, -62);
  }
});

test("device-adapters: parseTiltIBeaconManufacturerData decodifica quadro BLE iBeacon do Tilt", () => {
  // UUID Red: a495bb10-c5b1-4b44-b512-1370f02d74de, Major=68°F (0x0044), Minor=1050 (0x041a)
  const bytes = new Uint8Array([
    0x02, 0x15,
    0xa4, 0x95, 0xbb, 0x10, 0xc5, 0xb1, 0x4b, 0x44, 0xb5, 0x12, 0x13, 0x70, 0xf0, 0x2d, 0x74, 0xde,
    0x00, 0x44,
    0x04, 0x1a,
    0xc5,
  ]);
  const res = parseTiltIBeaconManufacturerData(bytes, -70);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.reading.identifier, "Red");
    assert.equal(res.reading.gravity, 1.05);
    assert.equal(res.reading.temperatureC, 20);
    assert.equal(res.reading.rssi, -70);
  }
});

test("device-adapters: iSpindel converte Plato e °F corretamente", () => {
  const res = normalizeISpindelPayload({
    name: "iSpindel-01",
    angle: 42.3,
    temperature: 68,
    temp_units: "F",
    battery: 4.12,
    gravity: 12.5, // °P
    RSSI: -55,
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.reading.deviceKind, "ispindel");
    assert.equal(res.reading.identifier, "iSpindel-01");
    assert.ok((res.reading.gravity ?? 0) > 1.049 && (res.reading.gravity ?? 0) < 1.052);
    assert.ok(Math.abs((res.reading.temperatureC ?? 0) - 20) < 0.05);
    assert.equal(res.reading.angle, 42.3);
    assert.equal(res.reading.batteryV, 4.12);
  }
});

test("device-adapters: RAPT Pill normaliza pontos SG e macAddress", () => {
  const res = normalizeRaptPillPayload({
    macAddress: "AA:BB:CC:DD:EE:FF",
    gravity: 1012,
    gravityUnit: "Points",
    temperature: 19.2,
    battery: 98,
    rssi: -68,
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.reading.deviceKind, "rapt");
    assert.equal(res.reading.identifier, "AA:BB:CC:DD:EE:FF");
    assert.equal(res.reading.gravity, 1.012);
    assert.equal(res.reading.temperatureC, 19.2);
  }
});

test("device-adapters: rejeita payloads incompletos sem quebrar", () => {
  const badTilt = normalizeDevicePayload("tilt", {});
  assert.equal(badTilt.ok, false);
  const badIspindel = normalizeDevicePayload("ispindel", { gravity: 1.05 });
  assert.equal(badIspindel.ok, false);
  const badRapt = normalizeDevicePayload("rapt", null);
  assert.equal(badRapt.ok, false);
});
