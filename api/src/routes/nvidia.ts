import { Router, type Request, type Response } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const NVIDIA_API_ORIGIN = "https://integrate.api.nvidia.com";
export const NVIDIA_PROXY_TIMEOUT_MS = 120_000;

type NvidiaFetch = typeof fetch;

export function createNvidiaRouter(
  fetcher: NvidiaFetch = fetch,
  timeoutMs = NVIDIA_PROXY_TIMEOUT_MS,
): Router {
  const router = Router();

  const forward = async (req: Request, res: Response): Promise<void> => {
    const authorization = req.get("authorization");
    if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) {
      res.status(401).json({ error: { message: "A chave da API NVIDIA é obrigatória." } });
      return;
    }

    if (req.method === "POST") {
      if (!req.is("application/json")) {
        res.status(415).json({ error: { message: "Content-Type application/json obrigatório." } });
        return;
      }
      if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
        res.status(400).json({ error: { message: "Corpo JSON inválido." } });
        return;
      }
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    timeout.unref();

    const abortOnDisconnect = () => {
      if (!res.writableEnded) controller.abort();
    };
    req.once("aborted", abortOnDisconnect);
    res.once("close", abortOnDisconnect);

    try {
      const query = new URL(req.originalUrl, "http://localhost").search;
      const upstream = await fetcher(`${NVIDIA_API_ORIGIN}${req.path}${query}`, {
        method: req.method,
        headers: {
          Authorization: authorization,
          Accept: req.get("accept") ?? "*/*",
          ...(req.method === "POST" ? { "Content-Type": req.get("content-type") ?? "application/json" } : {}),
        },
        ...(req.method === "POST" ? { body: JSON.stringify(req.body) } : {}),
        signal: controller.signal,
      });

      res.status(upstream.status);
      for (const header of ["content-type", "cache-control", "retry-after", "x-request-id"]) {
        const value = upstream.headers.get(header);
        if (value) res.setHeader(header, value);
      }
      res.setHeader("x-accel-buffering", "no");

      if (!upstream.body) {
        res.end();
        return;
      }

      res.flushHeaders();
      await pipeline(Readable.fromWeb(upstream.body), res);
    } catch {
      if (res.destroyed || req.aborted || (controller.signal.aborted && !timedOut)) return;
      if (timedOut) {
        if (res.headersSent) res.destroy();
        else res.status(504).json({ error: { message: "Tempo limite excedido ao conectar à NVIDIA NIM." } });
        return;
      }
      if (res.headersSent) res.destroy();
      else res.status(502).json({ error: { message: "Falha ao conectar à NVIDIA NIM." } });
    } finally {
      clearTimeout(timeout);
      req.off("aborted", abortOnDisconnect);
      res.off("close", abortOnDisconnect);
    }
  };

  router.get("/v1/models", forward);
  router.post("/v1/chat/completions", forward);
  router.use((req, res) => {
    const knownPath = req.path === "/v1/models" || req.path === "/v1/chat/completions";
    res.status(knownPath ? 405 : 404).json({
      error: { message: knownPath ? "Método não permitido." : "Endpoint NVIDIA não encontrado." },
    });
  });

  return router;
}
