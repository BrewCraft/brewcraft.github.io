import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeFermentationTrend,
  apparentAttenuation,
  checkAlerts,
  computeFermentationSummary,
  dedupeAlerts,
  dedupeReadings,
  estimateAbv,
  evaluateNoReadingAlert,
  gravityTrend,
  isStabilized,
  processDeviceReading,
  validateReading,
  type AlertConfig,
  type DeviceReading,
} from "./fermentation-monitor";

const r = (over: Partial<DeviceReading>): DeviceReading => ({
  id: over.id ?? crypto.randomUUID(),
  deviceId: over.deviceId ?? "d1",
  deviceKind: over.deviceKind ?? "tilt",
  timestamp: over.timestamp ?? new Date().toISOString(),
  source: over.source ?? "automatic",
  valid: over.valid ?? true,
  ...over,
});

test("fermentation-monitor: validateReading rejeita gravidade e temperatura fora de faixa", () => {
  assert.equal(validateReading({ gravity: 0.5 }).valid, false);
  assert.equal(validateReading({ gravity: 1.25 }).valid, false);
  assert.equal(validateReading({ temperatureC: -10 }).valid, false);
  assert.equal(validateReading({ temperatureC: 65 }).valid, false);
  assert.equal(validateReading({ gravity: 1.05, temperatureC: 20 }).valid, true);
  assert.equal(validateReading({}).valid, false);
});

test("fermentation-monitor: processDeviceReading marca leitura inválida e detecta duplicata", () => {
  const invalid = processDeviceReading({ deviceId: "d1", deviceKind: "tilt", gravity: 0.8, temperatureC: 20 }, []);
  assert.equal(invalid.valid, false);
  assert.equal(invalid.accepted, false);

  const t = new Date().toISOString();
  const first = processDeviceReading({ deviceId: "d1", deviceKind: "tilt", timestamp: t, gravity: 1.045, temperatureC: 20 }, []);
  assert.equal(first.accepted, true);

  const dup = processDeviceReading({ deviceId: "d1", deviceKind: "tilt", timestamp: t, gravity: 1.045, temperatureC: 20 }, [first.reading]);
  assert.equal(dup.duplicate, true);
  assert.equal(dup.accepted, false);
});

test("fermentation-monitor: dedupeReadings detecta duplicata por timestamp", () => {
  const t = new Date().toISOString();
  const a = r({ id: "a", timestamp: t, gravity: 1.05, temperatureC: 20 });
  const b = r({ id: "b", timestamp: t, gravity: 1.05, temperatureC: 20 });
  assert.equal(dedupeReadings([a], b), true);
});

test("fermentation-monitor: apparentAttenuation e estimateAbv calculam corretamente", () => {
  assert.ok(Math.abs(apparentAttenuation(1.050, 1.010) - 80) < 0.01);
  assert.ok(Math.abs(estimateAbv(1.050, 1.010) - 5.25) < 0.01);
});

test("fermentation-monitor: gravityTrend falling", () => {
  const now = Date.now();
  const readings = [
    r({ timestamp: new Date(now - 2 * 3600_000).toISOString(), gravity: 1.050, valid: true }),
    r({ timestamp: new Date(now - 1 * 3600_000).toISOString(), gravity: 1.040, valid: true }),
  ];
  assert.equal(gravityTrend(readings), "falling");
});

test("fermentation-monitor: isStabilized true quando variação pequena com janela suficiente", () => {
  const now = Date.now();
  const readings = [0, 1, 2].map(i => r({ timestamp: new Date(now - (2 - i) * 3600_000).toISOString(), gravity: 1.010, valid: true }));
  assert.equal(isStabilized(readings, 24, 0.001), true);
});

test("fermentation-monitor: leitura isolada ou rajada de segundos nunca declara fim da fermentação", () => {
  const now = Date.now();
  const single = [r({ timestamp: new Date(now).toISOString(), gravity: 1.010 })];
  const singleAnalysis = analyzeFermentationTrend(single, { stabilizationHours: 48 });
  assert.equal(singleAnalysis.stabilizationStatus, "insufficient");
  assert.equal(isStabilized(single, 48, 0.001), false);

  // Rajada de 3 leituras em 30 segundos não pode declarar estabilização
  const burst = [0, 10, 20].map(sec => r({ timestamp: new Date(now + sec * 1000).toISOString(), gravity: 1.010 }));
  assert.equal(isStabilized(burst, 48, 0.001), false);
});

test("fermentation-monitor: checkAlerts dispara temp_high mas ignora leituras inválidas", () => {
  const cfg: AlertConfig = { batchId: "b1", tempMax: 20, minIntervalMinutes: 30, enabled: true };
  const validRd = r({ gravity: 1.05, temperatureC: 25, valid: true });
  const ev = checkAlerts(cfg, validRd, [validRd]);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].condition, "temp_high");

  const invalidRd = r({ gravity: 0.4, temperatureC: 90, valid: false });
  assert.equal(checkAlerts(cfg, invalidRd, [invalidRd]).length, 0);
});

test("fermentation-monitor: regras individuais de alerta respeitam ativar/desativar", () => {
  const rd = r({ gravity: 1.004, temperatureC: 25, valid: true });
  const cfg: AlertConfig = {
    batchId: "b1",
    tempMax: 20,
    gravityMin: 1.008,
    minIntervalMinutes: 30,
    enabled: true,
    rules: { tempMax: false, gravityMin: true },
  };
  const ev = checkAlerts(cfg, rd, [rd]);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].condition, "gravity_low");
});

test("fermentation-monitor: ausência de leituras não gera falso positivo sem histórico válido", () => {
  const cfg: AlertConfig = { batchId: "b1", noReadingMinutes: 60, minIntervalMinutes: 30, enabled: true };
  assert.equal(evaluateNoReadingAlert(cfg, [], new Date()), null);
  assert.equal(evaluateNoReadingAlert(cfg, [r({ valid: false })], new Date()), null);

  const stale = r({ timestamp: new Date(Date.now() - 120 * 60_000).toISOString(), gravity: 1.02, valid: true });
  const fired = evaluateNoReadingAlert(cfg, [stale], new Date());
  assert.ok(fired);
  assert.equal(fired?.condition, "no_reading");
});

test("fermentation-monitor: variação anormal de gravidade detecta queda brusca e ignora ruído curto", () => {
  const now = Date.now();
  const cfg: AlertConfig = { batchId: "b1", maxGravityDropPerHour: 0.005, minIntervalMinutes: 30, enabled: true };
  const p1 = r({ id: "p1", timestamp: new Date(now - 3600_000).toISOString(), gravity: 1.050 });
  const p2 = r({ id: "p2", timestamp: new Date(now).toISOString(), gravity: 1.035 }); // 0.015 SG/h > 0.005
  const events = checkAlerts(cfg, p2, [p1, p2], new Date(now));
  assert.equal(events.some(e => e.condition === "gravity_drop"), true);

  // Jitter de 0.001 SG em 10s não deve disparar
  const j1 = r({ id: "j1", timestamp: new Date(now - 10_000).toISOString(), gravity: 1.050 });
  const j2 = r({ id: "j2", timestamp: new Date(now).toISOString(), gravity: 1.049 });
  const jitterEvents = checkAlerts(cfg, j2, [j1, j2], new Date(now));
  assert.equal(jitterEvents.some(e => e.condition === "gravity_drop"), false);
});

test("fermentation-monitor: dedupeAlerts respeita intervalo mesmo após dispensa", () => {
  const now = new Date();
  const e1 = { id: "1", batchId: "b1", configId: "b1", triggeredAt: now.toISOString(), condition: "temp_high", message: "x", dismissed: true };
  const e2 = { ...e1, id: "2", dismissed: false, triggeredAt: new Date(now.getTime() + 5 * 60_000).toISOString() };
  const out = dedupeAlerts([e1], [e2], 30);
  assert.equal(out.length, 0);
});

test("fermentation-monitor: computeFermentationSummary distingue medições automáticas/manuais e origem da OG", () => {
  const now = new Date("2026-11-27T12:00:00.000Z");
  const summary = computeFermentationSummary(
    [
      { date: "2026-11-25T12:00:00.000Z", sg: 1.050, tempC: 19.0, source: "manual", valid: true },
      { date: "2026-11-26T12:00:00.000Z", sg: 1.025, tempC: 19.5, source: "automatic", valid: true },
      { date: "2026-11-27T11:00:00.000Z", sg: 1.012, tempC: 19.8, source: "automatic", valid: true },
    ],
    1.052,
    { ogSource: "measured", now },
  );
  assert.equal(summary.automaticCount, 2);
  assert.equal(summary.manualCount, 1);
  assert.equal(summary.ogSource, "measured");
  assert.ok(Math.abs((summary.gravityDelta ?? 0) - 0.040) < 0.0001);
  assert.equal(summary.prolongedAbsence, false);
});
