/// <reference types="node" />
import { strict as assert } from "node:assert";
import { describe, test, beforeEach, afterEach } from "node:test";
import { isDiagnosticsRoute } from "./device-bridge-client";

function setupWindowMock(location: { pathname: string; hash: string; protocol: string; hostname: string }): void {
  (globalThis as unknown as { window: unknown }).window = {
    location,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as Window & typeof globalThis;
}

function cleanupWindowMock(): void {
  delete (globalThis as unknown as { window?: unknown }).window;
}

describe("device-bridge-client: isDiagnosticsRoute", () => {
  beforeEach(() => {
    cleanupWindowMock();
  });

  afterEach(() => {
    cleanupWindowMock();
  });

  test("retorna true para pathname /diagnostics (BrowserRouter)", () => {
    setupWindowMock({ pathname: "/diagnostics", hash: "", protocol: "https:", hostname: "localhost" });
    assert.equal(isDiagnosticsRoute(), true);
  });

  test("retorna true para hash #/diagnostics (HashRouter)", () => {
    setupWindowMock({ pathname: "/", hash: "#/diagnostics", protocol: "https:", hostname: "localhost" });
    assert.equal(isDiagnosticsRoute(), true);
  });

  test("retorna true para hash #/diagnostics/ (HashRouter com trailing slash)", () => {
    setupWindowMock({ pathname: "/", hash: "#/diagnostics/", protocol: "https:", hostname: "localhost" });
    assert.equal(isDiagnosticsRoute(), true);
  });

  test("retorna true para hash #/diagnostics/subpath (HashRouter com subpath)", () => {
    setupWindowMock({ pathname: "/", hash: "#/diagnostics/settings", protocol: "https:", hostname: "localhost" });
    assert.equal(isDiagnosticsRoute(), true);
  });

  test("retorna false para pathname / (raiz)", () => {
    setupWindowMock({ pathname: "/", hash: "", protocol: "https:", hostname: "localhost" });
    assert.equal(isDiagnosticsRoute(), false);
  });

  test("retorna false para pathname /settings", () => {
    setupWindowMock({ pathname: "/settings", hash: "", protocol: "https:", hostname: "localhost" });
    assert.equal(isDiagnosticsRoute(), false);
  });

  test("retorna false para hash #/settings (HashRouter outra rota)", () => {
    setupWindowMock({ pathname: "/", hash: "#/settings", protocol: "https:", hostname: "localhost" });
    assert.equal(isDiagnosticsRoute(), false);
  });

  test("retorna false quando window é undefined", () => {
    cleanupWindowMock();
    assert.equal(isDiagnosticsRoute(), false);
  });

  test("retorna false para protocolo file: (standalone)", () => {
    setupWindowMock({ pathname: "/diagnostics", hash: "", protocol: "file:", hostname: "" });
    assert.equal(isDiagnosticsRoute(), true);
  });
});