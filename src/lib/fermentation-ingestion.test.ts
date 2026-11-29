/// <reference types="node" />
import { strict as assert } from "node:assert";
import { beforeEach, describe, test } from "node:test";

const memoryStore = new Map<string, string>();
const localStorageMock: Storage = {
  getItem: (k: string) => (memoryStore.has(k) ? memoryStore.get(k)! : null),
  setItem: (k: string, v: string) => { memoryStore.set(k, String(v)); },
  removeItem: (k: string) => { memoryStore.delete(k); },
  clear: () => memoryStore.clear(),
  key: (index: number) => Array.from(memoryStore.keys())[index] ?? null,
  get length() { return memoryStore.size; },
};

(globalThis as unknown as { localStorage: Storage }).localStorage = localStorageMock;
(globalThis as unknown as { window: unknown }).window = {
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
  localStorage: localStorageMock,
};
(globalThis as unknown as { CustomEvent: unknown }).CustomEvent = class {
  type: string;
  detail: unknown;
  constructor(type: string, init?: { detail?: unknown }) {
    this.type = type;
    this.detail = init?.detail;
  }
};

const { read: readStore, write: writeStore } = await import("./store");
const { readAlertHistory, readDeviceReadings, readDevices, upsertAlertConfig, upsertDevice } = await import("./device-persistence");
const { evaluateProlongedAbsenceAcrossBatches, ingestDevicePayload } = await import("./fermentation-ingestion");
const { defaultEquipment } = await import("./recipe-calc");

describe("Motor de ingestão automática e alertas por lote", () => {
  beforeEach(() => {
    memoryStore.clear();
  });

  function seedBatch(status: "fermentacao" | "concluido" = "fermentacao") {
    writeStore("batches", [
      {
        id: "batch-1",
        number: 1,
        name: "APA Teste",
        recipeId: "r1",
        recipe: {
          id: "r1",
          name: "APA Teste",
          styleCode: "18B",
          author: "",
          notes: "",
          equipment: { ...defaultEquipment },
          mashSteps: [],
          fermentationTempC: 19,
          fermentationDays: 14,
          fermentables: [],
          hops: [],
          yeasts: [{ id: "y1", name: "US-05", attenuation: 80, packs: 1, price: 30 }],
          miscs: [],
          createdAt: "2026-11-20T00:00:00.000Z",
          updatedAt: "2026-11-20T00:00:00.000Z",
        },
        status,
        brewDate: "2026-11-20",
        measuredOg: 1.052,
        measurements: [
          {
            id: "m-manual",
            date: "2026-11-20T18:00:00.000Z",
            sg: 1.052,
            tempC: 19.0,
            source: "manual",
            deviceKind: "manual",
            valid: true,
          },
        ],
        notes: "",
        inventoryDeducted: false,
        createdAt: "2026-11-20T00:00:00.000Z",
      },
    ]);
  }

  test("registra leitura automática de Tilt no lote sem sobrescrever medições anteriores e deduplica repetição", () => {
    seedBatch("fermentacao");
    upsertDevice({
      id: "dev-tilt",
      kind: "tilt",
      label: "Tilt Vermelho",
      identifier: "Red",
      color: "Red",
      batchId: "batch-1",
      enabled: true,
    });

    const t1 = "2026-11-21T10:00:00.000Z";
    const r1 = ingestDevicePayload("tilt", { Color: "Red", SG: 1.032, Temp: 68, RSSI: -60, timestamp: t1 }, new Date(t1));
    assert.equal(r1.status, "recorded");
    assert.equal(r1.measurement?.source, "automatic");
    assert.equal(r1.measurement?.deviceKind, "tilt");

    const batchesAfter1 = readStore("batches");
    assert.equal(batchesAfter1[0].measurements.length, 2);
    assert.equal(batchesAfter1[0].measurements[0].id, "m-manual");
    assert.equal(batchesAfter1[0].measurements[1].sg, 1.032);

    // Duplicata dentro da janela deve ser ignorada
    const dup = ingestDevicePayload("tilt", { Color: "Red", SG: 1.032, Temp: 68, timestamp: "2026-11-21T10:00:10.000Z" });
    assert.equal(dup.status, "duplicate");
    assert.equal(readStore("batches")[0].measurements.length, 2);
  });

  test("leitura inválida não altera medições do lote, registra erro no dispositivo e nunca dispara alerta", () => {
    seedBatch("fermentacao");
    upsertDevice({
      id: "dev-ispindel",
      kind: "ispindel",
      label: "iSpindel #1",
      identifier: "iSpindel001",
      batchId: "batch-1",
      enabled: true,
    });
    upsertAlertConfig({
      batchId: "batch-1",
      tempMax: 22,
      gravityMin: 1.005,
      minIntervalMinutes: 30,
      enabled: true,
    });

    const res = ingestDevicePayload("ispindel", {
      name: "iSpindel001",
      gravity: 0.45, // fora da faixa
      temperature: 85, // fora da faixa
      timestamp: "2026-11-21T12:00:00.000Z",
    });

    assert.equal(res.status, "invalid");
    assert.equal(res.alertsTriggered.length, 0);
    assert.equal(readAlertHistory().length, 0);
    assert.equal(readStore("batches")[0].measurements.length, 1);
    const dev = readDevices()[0];
    assert.equal(dev.status, "error");
    assert.ok(dev.lastError);
    assert.equal(readDeviceReadings().length, 1);
    assert.equal(readDeviceReadings()[0].valid, false);
  });

  test("dispara alertas de temperatura respeitando minIntervalMinutes e não muta lote concluído", () => {
    seedBatch("fermentacao");
    upsertDevice({
      id: "dev-rapt",
      kind: "rapt",
      label: "RAPT Pill",
      identifier: "pill-abc",
      batchId: "batch-1",
      enabled: true,
    });
    upsertAlertConfig({
      batchId: "batch-1",
      tempMax: 21,
      minIntervalMinutes: 30,
      enabled: true,
    });

    const t1 = "2026-11-21T14:00:00.000Z";
    const first = ingestDevicePayload("rapt", { deviceId: "pill-abc", gravity: 1.025, temperature: 24.5, timestamp: t1 }, new Date(t1));
    assert.equal(first.status, "recorded");
    assert.equal(first.alertsTriggered.length, 1);
    assert.equal(first.alertsTriggered[0].condition, "temp_high");

    // Nova leitura 10 min depois ainda acima do máximo não deve repetir alerta por causa de minIntervalMinutes=30
    const t2 = "2026-11-21T14:10:00.000Z";
    const second = ingestDevicePayload("rapt", { deviceId: "pill-abc", gravity: 1.024, temperature: 25.0, timestamp: t2 }, new Date(t2));
    assert.equal(second.status, "recorded");
    assert.equal(second.alertsTriggered.length, 0);
    assert.equal(readAlertHistory().length, 1);

    // Lote concluído não deve receber novas medições automáticas
    const current = readStore("batches");
    writeStore("batches", [{ ...current[0], status: "concluido" }]);
    const t3 = "2026-11-21T15:00:00.000Z";
    const closedRes = ingestDevicePayload("rapt", { deviceId: "pill-abc", gravity: 1.020, temperature: 20.0, timestamp: t3 }, new Date(t3));
    assert.equal(closedRes.status, "recorded_closed_batch");
    assert.equal(readStore("batches")[0].measurements.length, 3);
  });

  test("evaluateProlongedAbsenceAcrossBatches não gera falso positivo sem medições e alerta quando há ausência real", () => {
    // Lote sem medições não gera alerta
    writeStore("batches", [
      {
        id: "batch-empty",
        number: 2,
        name: "Sem Leituras",
        recipeId: "r1",
        recipe: {
          id: "r1",
          name: "R1",
          styleCode: "18B",
          author: "",
          notes: "",
          equipment: { ...defaultEquipment },
          mashSteps: [],
          fermentationTempC: 19,
          fermentationDays: 14,
          fermentables: [],
          hops: [],
          yeasts: [],
          miscs: [],
          createdAt: "2026-11-20T00:00:00.000Z",
          updatedAt: "2026-11-20T00:00:00.000Z",
        },
        status: "fermentacao",
        brewDate: "2026-11-20",
        measurements: [],
        notes: "",
        inventoryDeducted: false,
        createdAt: "2026-11-20T00:00:00.000Z",
      },
    ]);
    upsertAlertConfig({
      batchId: "batch-empty",
      noReadingMinutes: 60,
      minIntervalMinutes: 30,
      enabled: true,
    });
    assert.equal(evaluateProlongedAbsenceAcrossBatches(new Date("2026-11-22T00:00:00.000Z")).length, 0);

    // Lote com última leitura há 5h gera no_reading
    seedBatch("fermentacao");
    upsertAlertConfig({
      batchId: "batch-1",
      noReadingMinutes: 120,
      minIntervalMinutes: 60,
      enabled: true,
    });
    const alerts = evaluateProlongedAbsenceAcrossBatches(new Date("2026-11-20T23:00:00.000Z"));
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].condition, "no_reading");
  });
});
