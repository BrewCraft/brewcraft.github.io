import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import express from "express";
import { test } from "node:test";
import { createNvidiaRouter, NVIDIA_API_ORIGIN } from "./nvidia.js";

const API_KEY = "nvapi-user-provided-test-key";

async function withServer(
  fetcher: typeof fetch,
  action: (baseUrl: string) => Promise<void>,
  timeoutMs?: number,
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use("/api/nvidia", createNvidiaRouter(fetcher, timeoutMs));
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  try {
    await action(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

test("proxy exige chave do usuário e recusa requisição sem autenticação", async () => {
  let upstreamCalled = false;
  await withServer(async () => {
    upstreamCalled = true;
    return new Response("unexpected");
  }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/nvidia/v1/models`);
    assert.equal(response.status, 401);
    assert.equal(upstreamCalled, false);
  });
});

test("proxy encaminha Authorization e streaming SSE sem bufferizar", async () => {
  const upstreamReady = deferred<void>();
  const releaseUpstream = deferred<void>();
  let upstreamUrl = "";
  let upstreamAuthorization = "";
  let upstreamBody = "";
  const fetcher: typeof fetch = async (input, init) => {
    upstreamUrl = String(input);
    upstreamAuthorization = new Headers(init?.headers).get("authorization") ?? "";
    upstreamBody = String(init?.body ?? "");

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"first"}}]}\n\n'));
        upstreamReady.resolve();
        void releaseUpstream.promise.then(() => {
          controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
          controller.close();
        });
      },
    });
    return new Response(body, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  };

  await withServer(fetcher, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/nvidia/v1/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ model: "test-model", stream: true }),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/);
    assert.equal(response.headers.get("x-accel-buffering"), "no");
    await upstreamReady.promise;

    const reader = response.body?.getReader();
    assert.ok(reader);
    const firstChunk = await reader.read();
    assert.match(new TextDecoder().decode(firstChunk.value), /"content":"first"/);
    assert.equal(upstreamUrl, `${NVIDIA_API_ORIGIN}/v1/chat/completions`);
    assert.equal(upstreamAuthorization, `Bearer ${API_KEY}`);
    assert.deepEqual(JSON.parse(upstreamBody), { model: "test-model", stream: true });

    releaseUpstream.resolve();
    const remaining = await reader.read();
    assert.match(new TextDecoder().decode(remaining.value), /\[DONE\]/);
    assert.equal((await reader.read()).done, true);
  });
});

test("proxy encaminha status e corpo de erros HTTP da NVIDIA", async () => {
  const fetcher: typeof fetch = async () => new Response(
    JSON.stringify({ error: { message: "modelo indisponível" } }),
    { status: 404, headers: { "Content-Type": "application/json" } },
  );
  await withServer(fetcher, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/nvidia/v1/models`, {
      headers: { Authorization: `Bearer ${API_KEY}` },
    });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: { message: "modelo indisponível" } });
  });
});

test("proxy retorna 504 quando a NVIDIA excede o timeout", async () => {
  const fetcher: typeof fetch = async (_input, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  });
  await withServer(fetcher, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/nvidia/v1/models`, {
      headers: { Authorization: `Bearer ${API_KEY}` },
    });
    assert.equal(response.status, 504);
    const body: unknown = await response.json();
    assert.ok(body && typeof body === "object" && "error" in body);
    const error = body.error;
    assert.ok(error && typeof error === "object" && "message" in error);
    assert.equal(error.message, "Tempo limite excedido ao conectar à NVIDIA NIM.");
  }, 20);
});

test("desconexão do cliente aborta a requisição upstream", async () => {
  const upstreamAborted = deferred<void>();
  const upstreamReady = deferred<void>();
  const fetcher: typeof fetch = async (_input, init) => {
    init?.signal?.addEventListener("abort", () => upstreamAborted.resolve(), { once: true });
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("data: first\n\n"));
        upstreamReady.resolve();
      },
    });
    return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
  };

  await withServer(fetcher, async (baseUrl) => {
    const controller = new AbortController();
    const response = await fetch(`${baseUrl}/api/nvidia/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ stream: true }),
      signal: controller.signal,
    });
    await upstreamReady.promise;
    controller.abort();
    await response.body?.cancel().catch(() => undefined);
    await Promise.race([
      upstreamAborted.promise,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("upstream não foi abortado")), 1000)),
    ]);
  });
});
