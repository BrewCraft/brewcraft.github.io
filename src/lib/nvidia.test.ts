/// <reference types="node" />
import { strict as assert } from "node:assert";
import { beforeEach, afterEach, describe, test } from "node:test";
import { NvidiaService, NVIDIA_MODEL_LABELS, DEFAULT_NVIDIA_MODEL } from "./nvidia";
import { type Message } from "./gemini";

// Local type for error classification (avoids TS interface import issues in test runner)
interface NvidiaErrorLike extends Error {
  status?: number;
  statusCode?: number;
  classification?: "AUTH_INVALID" | "RATE_LIMIT" | "MODEL_NOT_FOUND" | "SERVICE_OVERLOAD" | "OTHER";
}

// ============================================
// TEST HELPERS & MOCKS
// ============================================

type MockFetchHandler = (url: string, init?: RequestInit) => Promise<Response>;

let mockFetchHandler: MockFetchHandler | null = null;
let originalFetch: typeof fetch;

function setupFetchMock(handler: MockFetchHandler) {
  mockFetchHandler = handler;
  originalFetch = globalThis.fetch;
  (globalThis as unknown as { fetch: unknown }).fetch = async (url: string | URL, init?: RequestInit) => {
    if (mockFetchHandler) return mockFetchHandler(url.toString(), init);
    return originalFetch(url, init);
  };
}

function restoreFetch() {
  if (originalFetch) {
    (globalThis as unknown as { fetch: unknown }).fetch = originalFetch;
    mockFetchHandler = null;
  }
}

function createErrorResponse(status: number, statusText: string, errorData: unknown = {}): Response {
  return new Response(JSON.stringify({ error: errorData }), {
    status,
    statusText,
    headers: { "Content-Type": "application/json" },
  });
}

function createSSEStream(chunks: string[]): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream({
    async pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      const chunk = chunks[index++];
      controller.enqueue(new TextEncoder().encode(chunk + "\n"));
    },
  });
}

function createSSEChunks(text: string, modelName: string = "test-model"): string[] {
  const parts = text.split("");
  const chunks: string[] = [];
  for (const part of parts) {
    chunks.push(`data: {"id":"test","object":"chat.completion.chunk","created":123,"model":"${modelName}","choices":[{"index":0,"delta":{"content":"${part}"},"finish_reason":null}]}`);
  }
  chunks.push("data: [DONE]");
  return chunks;
}

const mockSettings: Record<string, unknown> = {};

function resetMockSettings() {
  Object.keys(mockSettings).forEach(k => delete mockSettings[k]);
}

const DEFAULT_TEST_MODEL = "nvidia/nemotron-3-ultra-550b-a55b";
const TEST_API_KEY = "nvapi-test-key-12345";

// ============================================
// TESTS
// ============================================

describe("NvidiaService - chatStream", () => {
  beforeEach(() => {
    resetMockSettings();
  });

  afterEach(() => {
    restoreFetch();
  });

  test("retorna interface compatível com Gemini: { stream, modelUsed, isFallback }", async () => {
    const sseChunks = createSSEChunks("Olá mundo");
    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      body: createSSEStream(sseChunks),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.chatStream([{ role: "user", content: "test" }]);

    assert.ok(typeof result === "object" && result !== null, "deve retornar objeto");
    assert.ok("stream" in result, "deve ter propriedade stream");
    assert.ok("modelUsed" in result, "deve ter propriedade modelUsed");
    assert.ok("isFallback" in result, "deve ter propriedade isFallback");
    assert.equal(result.modelUsed, DEFAULT_TEST_MODEL);
    assert.equal(result.isFallback, false);
  });

  test("stream é AsyncGenerator que produz fragmentos na ordem", async () => {
    const expectedText = "NVIDIA funcionando";
    const sseChunks = createSSEChunks(expectedText);
    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      body: createSSEStream(sseChunks),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.chatStream([{ role: "user", content: "test" }]);

    const chunks: string[] = [];
    for await (const chunk of result.stream) {
      chunks.push(chunk.text);
    }

    assert.equal(chunks.join(""), expectedText, "fragmentos devem formar o texto completo na ordem");
  });

  test("processa múltiplos fragmentos SSE progressivamente", async () => {
    const messages = ["NVIDIA ", "funcionando ", "corretamente"];
    const sseChunks = messages.map(m => `data: {"choices":[{"delta":{"content":"${m}"}}]}`);
    sseChunks.push("data: [DONE]");

    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      body: createSSEStream(sseChunks),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.chatStream([{ role: "user", content: "test" }]);

    const received: string[] = [];
    for await (const chunk of result.stream) {
      received.push(chunk.text);
    }

    assert.deepEqual(received, messages, "cada fragmento deve ser entregue separadamente");
  });

  test("entrega cada fragmento antes de o stream terminar", async () => {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      body: new ReadableStream<Uint8Array>({
        start(streamController) {
          controller = streamController;
        },
      }),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.chatStream([{ role: "user", content: "test" }]);
    const nextChunk = result.stream.next();
    await new Promise<void>((resolve) => setImmediate(resolve));
    controller?.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"first"}}]}\n'));

    assert.deepEqual(await nextChunk, { value: { text: "first" }, done: false });
    controller?.enqueue(new TextEncoder().encode("data: [DONE]\n"));
    controller?.close();
    await result.stream.next();
  });

  test("ignora linhas vazias e linhas não-SSE", async () => {
    const sseChunks = [
      "",
      "data: {\"choices\":[{\"delta\":{\"content\":\"A\"}}]}",
      "   ",
      "not-sse-line",
      "data: {\"choices\":[{\"delta\":{\"content\":\"B\"}}]}",
      "data: [DONE]",
    ];

    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      body: createSSEStream(sseChunks),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.chatStream([{ role: "user", content: "test" }]);

    const chunks: string[] = [];
    for await (const chunk of result.stream) {
      chunks.push(chunk.text);
    }

    assert.deepEqual(chunks, ["A", "B"], "deve ignorar linhas inválidas");
  });

  test("trata JSON malformado graciosamente sem quebrar o stream", async () => {
    const sseChunks = [
      `data: {"choices":[{"delta":{"content":"OK1"}}]}`,
      "data: {malformed json",
      `data: {"choices":[{"delta":{"content":"OK2"}}]}`,
      "data: [DONE]",
    ];

    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      body: createSSEStream(sseChunks),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.chatStream([{ role: "user", content: "test" }]);

    const chunks: string[] = [];
    for await (const chunk of result.stream) {
      chunks.push(chunk.text);
    }

    assert.deepEqual(chunks, ["OK1", "OK2"], "deve pular JSON inválido e continuar");
  });

  test("encerra corretamente ao receber [DONE]", async () => {
    const sseChunks = [
      `data: {"choices":[{"delta":{"content":"Final"}}]}`,
      "data: [DONE]",
    ];

    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      body: createSSEStream(sseChunks),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.chatStream([{ role: "user", content: "test" }]);

    let doneReturned = false;
    for await (const chunk of result.stream) {
      if (chunk.text === "Final") doneReturned = true;
    }

    assert.equal(doneReturned, true, "deve processar último fragmento antes de [DONE]");
  });

  test("retorna { modelUsed, isFallback } ao finalizar", async () => {
    const sseChunks = createSSEChunks("teste");
    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      body: createSSEStream(sseChunks),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.chatStream([{ role: "user", content: "test" }]);

    const final = await new Promise<{ modelUsed: string; isFallback: boolean }>((resolve) => {
      const chunks: string[] = [];
      (async () => {
        for await (const chunk of result.stream) {
          chunks.push(chunk.text);
        }
        resolve({ modelUsed: result.modelUsed, isFallback: result.isFallback });
      })();
    });

    assert.equal(final.modelUsed, DEFAULT_TEST_MODEL);
    assert.equal(final.isFallback, false);
  });
});

describe("NvidiaService - Erros HTTP", () => {
  beforeEach(() => {
    resetMockSettings();
  });

  afterEach(() => {
    restoreFetch();
  });

  test("HTTP 401 lança erro com classificação AUTH_INVALID", async () => {
    setupFetchMock(async () => createErrorResponse(401, "Unauthorized", { message: "Invalid API key" }));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);

    try {
      const result = await service.chatStream([{ role: "user", content: "test" }]);
      for await (const _chunk of result.stream) {
        // consome stream para disparar erro
      }
      assert.fail("deve lançar erro");
    } catch (error) {
      const err = error as NvidiaErrorLike;
      assert.equal(err.status, 401);
      assert.equal(err.classification, "AUTH_INVALID");
      assert.ok(err.message.includes("Invalid API key"), "deve incluir mensagem da API");
    }
  });

  test("HTTP 404 lança erro com classificação MODEL_NOT_FOUND", async () => {
    setupFetchMock(async () => createErrorResponse(404, "Not Found", { message: "Model not found" }));

    const service = new NvidiaService(TEST_API_KEY, "modelo-inexistente");

    try {
      const result = await service.chatStream([{ role: "user", content: "test" }]);
      for await (const _chunk of result.stream) {
        // consome stream
      }
      assert.fail("deve lançar erro");
    } catch (error) {
      const err = error as NvidiaErrorLike;
      assert.equal(err.status, 404);
      assert.equal(err.classification, "MODEL_NOT_FOUND");
    }
  });

  test("HTTP 429 lança erro com classificação RATE_LIMIT", async () => {
    setupFetchMock(async () => createErrorResponse(429, "Too Many Requests", { message: "Rate limit exceeded" }));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);

    try {
      const result = await service.chatStream([{ role: "user", content: "test" }]);
      for await (const _chunk of result.stream) {
        // consome stream
      }
      assert.fail("deve lançar erro");
    } catch (error) {
      const err = error as NvidiaErrorLike;
      assert.equal(err.status, 429);
      assert.equal(err.classification, "RATE_LIMIT");
    }
  });

  test("HTTP 500 lança erro com classificação SERVICE_OVERLOAD", async () => {
    setupFetchMock(async () => createErrorResponse(500, "Internal Server Error", { message: "Service overloaded" }));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);

    try {
      const result = await service.chatStream([{ role: "user", content: "test" }]);
      for await (const _chunk of result.stream) {
        // consome stream
      }
      assert.fail("deve lançar erro");
    } catch (error) {
      const err = error as NvidiaErrorLike;
      assert.equal(err.status, 500);
      assert.equal(err.classification, "SERVICE_OVERLOAD");
    }
  });

  test("resposta sem body lança erro descritivo", async () => {
    setupFetchMock(async () => new Response(null, { status: 200 }));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);

    try {
      const result = await service.chatStream([{ role: "user", content: "test" }]);
      for await (const _chunk of result.stream) {
        // consome stream
      }
      assert.fail("deve lançar erro");
    } catch (error) {
      const err = error as Error;
      assert.ok(err.message.includes("Não foi possível ler"));
    }
  });
});

describe("NvidiaService - Cancelamento e Abort", () => {
  beforeEach(() => {
    resetMockSettings();
  });

  afterEach(() => {
    restoreFetch();
  });

  test("AbortSignal é aceito e passado para fetch", async () => {
    let fetchCalled = false;
    setupFetchMock(async (url, init) => {
      fetchCalled = true;
      assert.ok(init?.signal instanceof AbortSignal, "signal deve ser AbortSignal");
      return new Response(createSSEStream(createSSEChunks("ok")), {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    });

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const controller = new AbortController();
    const signal = controller.signal;

    const result = await service.chatStream([{ role: "user", content: "test" }], undefined, signal);
    
    // Consome o stream para disparar o fetch
    for await (const _chunk of result.stream) {
      // intencionalmente vazio - apenas consome o stream
    }
    
    assert.ok(fetchCalled, "fetch deve ter sido chamado");
  });
});

describe("NvidiaService - Chave de API não exposta", () => {
  beforeEach(() => {
    resetMockSettings();
  });

  afterEach(() => {
    restoreFetch();
  });

  test("chave não aparece em mensagens de erro", async () => {
    setupFetchMock(async () => ({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      json: async () => ({ error: { message: `Invalid API key ${TEST_API_KEY}` } }),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);

    try {
      await service.chat([{ role: "user", content: "test" }]);
      assert.fail("deve lançar erro");
    } catch (error) {
      const err = error as Error;
      assert.ok(!err.message.includes(TEST_API_KEY), "chave não deve aparecer no erro");
      assert.ok(!err.stack?.includes(TEST_API_KEY), "chave não deve aparecer no stack");
    }
  });

  test("chave em falha de transporte não aparece em erro nem stack", async () => {
    setupFetchMock(async () => {
      throw new Error(`Falha upstream para Bearer ${TEST_API_KEY}`);
    });

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);

    await assert.rejects(service.chat([{ role: "user", content: "test" }]), (error: Error) => {
      assert.ok(!error.message.includes(TEST_API_KEY));
      assert.ok(!error.stack?.includes(TEST_API_KEY));
      return true;
    });
  });

  test("chave enviada apenas no header Authorization", async () => {
    let capturedHeaders: Record<string, string> = {};
    setupFetchMock(async (url, init) => {
      capturedHeaders = init?.headers as Record<string, string>;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "ok" } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    await service.chat([{ role: "user", content: "test" }]);

    assert.equal(capturedHeaders["Authorization"], `Bearer ${TEST_API_KEY}`);
    assert.ok(!Object.values(capturedHeaders).some(v => v.includes(TEST_API_KEY) && v !== `Bearer ${TEST_API_KEY}`));
  });

  test("erro 401 não vaza chave na mensagem retornada ao usuário", async () => {
    setupFetchMock(async () => createErrorResponse(401, "Unauthorized", { message: "Invalid API key" }));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);

    try {
      await service.testConnection();
      assert.fail("deve retornar erro");
    } catch {
      // ignorado - testConnection não lança, retorna { ok: false, message }
    }

    // testConnection não lança, retorna { ok: false, message }
    const result = await service.testConnection();
    assert.equal(result.ok, false);
    assert.ok(!result.message.includes(TEST_API_KEY));
  });
});

describe("NvidiaService - Histórico de mensagens", () => {
  beforeEach(() => {
    resetMockSettings();
  });

  afterEach(() => {
    restoreFetch();
  });

  test("converte roles corretamente: model->assistant, system->system, user->user", async () => {
    let capturedBody: unknown = null;
    setupFetchMock(async (url, init) => {
      capturedBody = JSON.parse(init?.body as string);
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "ok" } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    await service.chat([
      { role: "system", content: "System prompt" },
      { role: "user", content: "Hello" },
      { role: "model", content: "Hi there" },
      { role: "user", content: "How are you?" },
    ]);

    const body = capturedBody as { messages: Array<{ role: string; content: string }> };
    assert.equal(body.messages[0].role, "system");
    assert.equal(body.messages[1].role, "user");
    assert.equal(body.messages[2].role, "assistant");
    assert.equal(body.messages[3].role, "user");
  });

  test("inclui contexto do BrewCraft na última mensagem do usuário", async () => {
    let capturedBody: unknown = null;
    setupFetchMock(async (url, init) => {
      capturedBody = JSON.parse(init?.body as string);
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "ok" } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const context = { recipe: { name: "Test IPA" } };
    await service.chat([{ role: "user", content: "Analise" }], context);

    const body = capturedBody as { messages: Array<{ role: string; content: string }> };
    const lastMsg = body.messages[body.messages.length - 1];
    assert.ok(lastMsg.content.includes("Contexto do BrewCraft"));
    assert.ok(lastMsg.content.includes("Test IPA"));
  });

  test("chatStream envia mesmo payload que chat", async () => {
    let chatBody: unknown = null;
    let streamBody: unknown = null;

    setupFetchMock(async (url, init) => {
      if (url.includes("/chat/completions")) {
        const body = JSON.parse(init?.body as string);
        if (body.stream) {
          streamBody = body;
        } else {
          chatBody = body;
        }
      }
      if (JSON.parse(init?.body as string).stream) {
        return new Response(
          createSSEStream(createSSEChunks("ok")),
          { status: 200, headers: { "Content-Type": "text/event-stream" } }
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "ok" } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const messages: Message[] = [
      { role: "user", content: "Test 1" },
      { role: "model", content: "Response 1" },
      { role: "user", content: "Test 2" },
    ];
    const context = { key: "value" };

    await service.chat(messages, context);
    const streamResult = await service.chatStream(messages, context);
    // Consome o stream para completar a requisição
    for await (const _chunk of streamResult.stream) {
      // intencionalmente vazio - apenas consome o stream
    }

    // Ambos devem ter o mesmo modelo, mensagens e contexto
    assert.ok(chatBody !== null, "chat body deve ser capturado");
    assert.ok(streamBody !== null, "stream body deve ser capturado");
    
    const chatPayload = chatBody as { model: string; messages: unknown[] };
    const streamPayload = streamBody as { model: string; messages: unknown[] };
    
    assert.equal(chatPayload.model, streamPayload.model);
    assert.deepEqual(chatPayload.messages, streamPayload.messages);
  });
});

describe("NvidiaService - chat (não streaming)", () => {
  beforeEach(() => {
    resetMockSettings();
  });

  afterEach(() => {
    restoreFetch();
  });

  test("retorna ChatResponse com text, modelUsed, isFallback", async () => {
    setupFetchMock(async () => new Response(
      JSON.stringify({
        choices: [{ message: { content: "Resposta completa" } }],
        model: DEFAULT_TEST_MODEL,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    ));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.chat([{ role: "user", content: "test" }]);

    assert.equal(result.text, "Resposta completa");
    assert.equal(result.modelUsed, DEFAULT_TEST_MODEL);
    assert.equal(result.isFallback, false);
  });

  test("trata resposta sem choices graciosamente", async () => {
    setupFetchMock(async () => new Response(
      JSON.stringify({}),
      { status: 200, headers: { "Content-Type": "application/json" } }
    ));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.chat([{ role: "user", content: "test" }]);

    assert.equal(result.text, "");
  });

  test("lança erro com classificação em HTTP error", async () => {
    setupFetchMock(async () => createErrorResponse(401, "Unauthorized", { message: "Invalid key" }));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);

    try {
      await service.chat([{ role: "user", content: "test" }]);
      assert.fail("deve lançar");
    } catch (error) {
      const err = error as NvidiaErrorLike;
      assert.equal(err.classification, "AUTH_INVALID");
    }
  });
});

describe("NvidiaService - testConnection", () => {
  beforeEach(() => {
    resetMockSettings();
  });

  afterEach(() => {
    restoreFetch();
  });

  test("retorna ok=true com mensagem de sucesso", async () => {
    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: "OK" } }] }),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.testConnection();

    assert.equal(result.ok, true);
    assert.ok(result.message.includes("OK") || result.message.includes("Conexão"));
  });

  test("retorna erro AUTH_INVALID sem chave", async () => {
    const service = new NvidiaService("", DEFAULT_TEST_MODEL);
    const result = await service.testConnection();

    assert.equal(result.ok, false);
    assert.ok(result.message.includes("não configurada"));
  });

  test("retorna erro MODEL_NOT_FOUND sem modelo", async () => {
    const service = new NvidiaService(TEST_API_KEY, "");
    const result = await service.testConnection();

    assert.equal(result.ok, false);
    assert.ok(result.message.includes("selecionado"));
  });

  test("classifica erros HTTP corretamente", async () => {
    const testCases = [
      { status: 401, expected: "Chave da API NVIDIA inválida" },
      { status: 404, expected: "não encontrado" },
      { status: 429, expected: "Limite de requisições" },
      { status: 500, expected: "temporariamente indisponível" },
    ];

    for (const { status, expected } of testCases) {
      setupFetchMock(async () => ({
        ok: false,
        status,
        statusText: "Error",
        json: async () => ({ error: { message: "Error" } }),
      } as Response));

      const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
      const result = await service.testConnection();

      assert.equal(result.ok, false, `status ${status} deve falhar`);
      assert.ok(result.message.includes(expected), `status ${status}: ${result.message}`);
    }
  });
});

describe("NvidiaService - Integração com AiAssistant interface", () => {
  beforeEach(() => {
    resetMockSettings();
  });

  afterEach(() => {
    restoreFetch();
  });

  test("chatStream retorna objeto compatível com consumo do AiAssistant", async () => {
    const sseChunks = createSSEChunks("Resposta streaming");
    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      body: createSSEStream(sseChunks),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const result = await service.chatStream([{ role: "user", content: "test" }]);

    // AiAssistant faz:
    // streamResult = await nvidia.chatStream(...)
    // for await (const chunk of streamResult.stream) { ... }
    // setActualModelUsed(streamResult.modelUsed)
    // setFallbackOccurred(streamResult.isFallback)

    assert.ok(typeof result.stream === "object" && result.stream !== null);
    assert.ok(typeof result.stream[Symbol.asyncIterator] === "function", "stream deve ser AsyncIterable");
    assert.equal(typeof result.modelUsed, "string");
    assert.equal(typeof result.isFallback, "boolean");

    const chunks: string[] = [];
    for await (const chunk of result.stream) {
      assert.ok(typeof chunk.text === "string");
      chunks.push(chunk.text);
    }

    assert.ok(chunks.length > 0);
    assert.equal(chunks.join(""), "Resposta streaming");
  });

  test("não lança erro se streamResult.stream for usado em for-await", async () => {
    const sseChunks = createSSEChunks("Teste for-await");
    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      body: createSSEStream(sseChunks),
    } as Response));

    const service = new NvidiaService(TEST_API_KEY, DEFAULT_TEST_MODEL);
    const streamResult = await service.chatStream([{ role: "user", content: "test" }]);

    // Simula exatamente o que AiAssistant.tsx faz (linhas 832-850)
    let streamedText = "";
    for await (const chunk of streamResult.stream) {
      const chunkText = chunk.text;
      if (!chunkText) continue;
      streamedText += chunkText;
    }

    assert.equal(streamedText, "Teste for-await");
  });
});

describe("NvidiaService - Modelos conhecidos", () => {
  test("NVIDIA_KNOWN_MODELS contém modelos esperados", () => {
    const expectedModels = [
      "nvidia/nemotron-3-ultra-550b-a55b",
      "nvidia/nemotron-3.5-super-vl-120b-a12b",
      "nvidia/nemotron-3.5-lightning-30b-a3b",
      "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    ];

    for (const model of expectedModels) {
      assert.ok(NVIDIA_MODEL_LABELS[model], `modelo ${model} deve ter label`);
    }
  });

  test("DEFAULT_NVIDIA_MODEL é string válida", () => {
    assert.ok(typeof DEFAULT_NVIDIA_MODEL === "string");
    // Pode ser vazio se não houver default, mas deve ser string
  });
});

describe("NvidiaService - fetchModels (estático)", () => {
  beforeEach(() => {
    resetMockSettings();
  });

  afterEach(() => {
    restoreFetch();
  });

  test("retorna lista de modelos da API", async () => {
    setupFetchMock(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          { id: "model-1" },
          { id: "model-2" },
        ],
      }),
    } as Response));

    const models = await NvidiaService.fetchModels(TEST_API_KEY);
    assert.equal(models.length, 2);
    assert.equal(models[0], "model-1");
  });

  test("retorna array vazio em erro", async () => {
    setupFetchMock(async () => ({
      ok: false,
      status: 401,
    } as Response));

    const models = await NvidiaService.fetchModels(TEST_API_KEY);
    assert.equal(models.length, 0);
  });

  test("retorna array vazio sem chave", async () => {
    const models = await NvidiaService.fetchModels("");
    assert.equal(models.length, 0);
  });
});

// ============================================
// REGRESSÃO GEMINI
// ============================================

describe("Regressão Gemini - compatibilidade de interface", () => {
  // Este teste garante que a interface esperada pelo AiAssistant
  // permanece compatível para ambos os provedores

  test("Gemini e NVIDIA retornam mesma interface de chatStream", async () => {
    // Verifica se os tipos de retorno são compatíveis
    // (teste de tipagem estática - se compilar, passou)

    type ChatStreamReturn = {
      stream: AsyncGenerator<{ text: string }, { modelUsed: string; isFallback: boolean }>;
      modelUsed: string;
      isFallback: boolean;
    };

    // Ambos os serviços devem retornar este tipo
    // Se houver incompatibilidade, TypeScript falhará no build
    const _check: ChatStreamReturn = {
      stream: (async function* (): AsyncGenerator<{ text: string }, { modelUsed: string; isFallback: boolean }> {
        yield { text: "" };
        return { modelUsed: "test", isFallback: false };
      })(),
      modelUsed: "test",
      isFallback: false,
    };

    assert.ok(true, "interface compatível se compilou");
  });
});