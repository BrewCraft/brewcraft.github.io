/// <reference types="node" />
import { strict as assert } from "node:assert";
import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createServer as createViteServer } from "vite";
import { createNvidiaProxyOptions } from "./nvidia-proxy";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

test("proxy NVIDIA encaminha Authorization, stream progressivo e cancelamento sem registrar a chave", async () => {
  const apiKey = "nvapi-proxy-mock-secret";
  const upstreamStarted = deferred<void>();
  const upstreamRequestComplete = deferred<void>();
  const upstreamClosed = deferred<void>();
  let upstreamPath = "";
  let upstreamAuthorization = "";
  let upstreamContentType = "";
  let upstreamBody = "";

  const upstream = createHttpServer((request, response) => {
    upstreamPath = request.url ?? "";
    upstreamAuthorization = request.headers.authorization ?? "";
    upstreamContentType = request.headers["content-type"] ?? "";
    const bodyChunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => bodyChunks.push(chunk));
    request.on("end", () => {
      upstreamBody = Buffer.concat(bodyChunks).toString();
      upstreamRequestComplete.resolve();
    });
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.write('data: {"choices":[{"delta":{"content":"first"}}]}\n\n');
    upstreamStarted.resolve();
    response.on("close", () => upstreamClosed.resolve());
  });

  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const upstreamAddress = upstream.address() as AddressInfo;
  const vite = await createViteServer({
    configFile: false,
    appType: "custom",
    logLevel: "silent",
    server: {
      host: "127.0.0.1",
      port: 0,
      strictPort: true,
      proxy: createNvidiaProxyOptions(`http://127.0.0.1:${upstreamAddress.port}`),
    },
  });

  const capturedLogs: string[] = [];
  const originalConsole = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
  };
  const captureLog = (...args: unknown[]) => capturedLogs.push(args.map(String).join(" "));

  try {
    await vite.listen();
    const viteAddress = vite.httpServer?.address() as AddressInfo;
    const controller = new AbortController();

    console.log = captureLog;
    console.info = captureLog;
    console.warn = captureLog;
    console.error = captureLog;

    const response = await fetch(`http://127.0.0.1:${viteAddress.port}/api/nvidia/v1/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: "test-model", stream: true }),
      signal: controller.signal,
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/);
    await upstreamStarted.promise;

    const reader = response.body?.getReader();
    assert.ok(reader);
    const firstChunk = await reader.read();
    assert.match(new TextDecoder().decode(firstChunk.value), /"content":"first"/);
    await upstreamRequestComplete.promise;
    assert.equal(upstreamPath, "/v1/chat/completions");
    assert.equal(upstreamAuthorization, `Bearer ${apiKey}`);
    assert.equal(upstreamContentType, "application/json");
    assert.deepEqual(JSON.parse(upstreamBody), { model: "test-model", stream: true });

    controller.abort();
    await reader.read().catch(() => ({ done: true, value: undefined }));
    const upstreamWasClosed = await Promise.race([
      upstreamClosed.promise.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000)),
    ]);
    assert.equal(upstreamWasClosed, true, "cancelamento do navegador deve fechar o stream upstream");
    assert.ok(capturedLogs.every((log) => !log.includes(apiKey)), "chave não deve aparecer em logs");
  } finally {
    console.log = originalConsole.log;
    console.info = originalConsole.info;
    console.warn = originalConsole.warn;
    console.error = originalConsole.error;
    await vite.close();
    await new Promise<void>((resolve, reject) => {
      upstream.close((error) => error ? reject(error) : resolve());
    });
  }
});

test("proxy NVIDIA preserva status e mensagem de erro do upstream", async () => {
  const upstream = createHttpServer((_request, response) => {
    response.writeHead(429, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ error: { message: "rate limit" } }));
  });

  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const upstreamAddress = upstream.address() as AddressInfo;
  const vite = await createViteServer({
    configFile: false,
    appType: "custom",
    logLevel: "silent",
    server: {
      host: "127.0.0.1",
      port: 0,
      strictPort: true,
      proxy: createNvidiaProxyOptions(`http://127.0.0.1:${upstreamAddress.port}`),
    },
  });

  try {
    await vite.listen();
    const viteAddress = vite.httpServer?.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${viteAddress.port}/api/nvidia/v1/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: "Bearer nvapi-test-error",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: "test-model" }),
    });

    assert.equal(response.status, 429);
    assert.match(response.headers.get("content-type") ?? "", /application\/json/);
    assert.deepEqual(await response.json(), { error: { message: "rate limit" } });
  } finally {
    await vite.close();
    await new Promise<void>((resolve, reject) => {
      upstream.close((error) => error ? reject(error) : resolve());
    });
  }
});
