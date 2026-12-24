/// <reference types="node" />
import { strict as assert } from "node:assert";
import { describe, test } from "node:test";
import { NVIDIA_DEV_BASE_URL, resolveNvidiaBaseUrl } from "./nvidia";

describe("URL do proxy NVIDIA", () => {
  test("usa proxy relativo no desenvolvimento", () => {
    assert.equal(resolveNvidiaBaseUrl(false), "/api/nvidia/v1");
    assert.equal(resolveNvidiaBaseUrl(false, "https://api.example.test"), NVIDIA_DEV_BASE_URL);
  });

  test("usa backend HTTPS configurado em produção", () => {
    assert.equal(
      resolveNvidiaBaseUrl(true, "https://api.example.test/"),
      "https://api.example.test/v1",
    );
    assert.equal(
      resolveNvidiaBaseUrl(true, "https://api.example.test/brewcraft"),
      "https://api.example.test/brewcraft/v1",
    );
  });

  test("aceita backend já com sufixo /v1", () => {
    assert.equal(
      resolveNvidiaBaseUrl(true, "https://api.example.test/v1"),
      "https://api.example.test/v1",
    );
  });

  test("recusa backend ausente, HTTP ou com credenciais/query", () => {
    assert.equal(resolveNvidiaBaseUrl(true), null);
    assert.equal(resolveNvidiaBaseUrl(true, ""), null);
    assert.equal(resolveNvidiaBaseUrl(true, "http://api.example.test"), null);
    assert.equal(resolveNvidiaBaseUrl(true, "https://user:pass@api.example.test"), null);
    assert.equal(resolveNvidiaBaseUrl(true, "https://api.example.test?token=secret"), null);
  });
});
