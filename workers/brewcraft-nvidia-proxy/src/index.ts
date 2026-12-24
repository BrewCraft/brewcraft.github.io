type Env = {
  ALLOWED_ORIGINS: string;
};

const NVIDIA_API_ORIGIN = "https://integrate.api.nvidia.com";

function getAllowedOrigins(env: Env): Set<string> {
  const configured = env.ALLOWED_ORIGINS ?? "";
  return new Set(configured.split(",").map((value) => value.trim()).filter(Boolean));
}

function readAllowedOrigin(request: Request, env: Env): string | null {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  return getAllowedOrigins(env).has(origin) ? origin : null;
}

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function getPath(request: Request): string {
  return new URL(request.url).pathname;
}

function isKnownNvidiaPath(path: string): boolean {
  return path === "/v1/models" || path === "/v1/chat/completions";
}

function isAllowedNvidiaRequest(request: Request): boolean {
  const path = getPath(request);
  if (request.method === "GET" && path === "/v1/models") return true;
  if (request.method === "POST" && path === "/v1/chat/completions") return true;
  return false;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      const origin = readAllowedOrigin(request, env);
      if (!origin) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: buildCorsHeaders(origin) });
    }

    const origin = readAllowedOrigin(request, env);
    if (!origin) {
      return new Response(null, { status: 403 });
    }

    const path = getPath(request);
    if (!isKnownNvidiaPath(path)) {
      return new Response(null, { status: 404, headers: buildCorsHeaders(origin) });
    }
    if (!isAllowedNvidiaRequest(request)) {
      return new Response(null, { status: 405, headers: buildCorsHeaders(origin) });
    }

    // Repassa apenas os headers Authorization e Content-Type do cliente.
    const headers: Record<string, string> = {};
    const authorization = request.headers.get("Authorization");
    if (authorization) {
      headers["Authorization"] = authorization;
    }
    const contentType = request.headers.get("Content-Type");
    if (contentType) {
      headers["Content-Type"] = contentType;
    }

    const upstreamUrl = new URL(path, NVIDIA_API_ORIGIN);
    const upstreamRequest = new Request(upstreamUrl, {
      method: request.method,
      headers,
      ...(request.method === "POST" && request.body ? { body: request.body, duplex: "half" } : {}),
    } as RequestInit);

    const upstreamResponse = await fetch(upstreamRequest);

    // Passa o corpo do upstream direto (sem bufferizar) e adiciona os cabeçalhos CORS.
    const responseHeaders = new Headers(upstreamResponse.headers);
    for (const [key, value] of Object.entries(buildCorsHeaders(origin))) {
      responseHeaders.set(key, value);
    }
    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      headers: responseHeaders,
    });
  },
};
