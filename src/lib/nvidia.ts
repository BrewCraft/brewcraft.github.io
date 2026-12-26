import { type Message } from "./gemini";
import { buildBrewCraftSystemPrompt, type BrewModeId } from "./ai-copilot";

export const NVIDIA_DEV_BASE_URL = "/api/nvidia/v1";
const isProductionBuild = import.meta.env?.PROD === true;

export function resolveNvidiaBaseUrl(isProduction: boolean, backendUrl?: string): string | null {
  if (!isProduction) return NVIDIA_DEV_BASE_URL;
  if (!backendUrl?.trim()) return null;

  try {
    const url = new URL(backendUrl.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    const basePath = url.pathname.replace(/\/+$/, "");
    if (basePath.endsWith("/v1")) {
      return `${url.origin}${basePath}`;
    }
    return `${url.origin}${basePath}/v1`;
  } catch {
    return null;
  }
}

export const NVIDIA_BASE_URL = resolveNvidiaBaseUrl(
  isProductionBuild,
  import.meta.env?.VITE_NVIDIA_API_URL,
);
export const NVIDIA_PROXY_AVAILABLE = NVIDIA_BASE_URL !== null;
export const NVIDIA_UNAVAILABLE_MESSAGE = isProductionBuild
  ? "NVIDIA NIM indisponível: configure VITE_NVIDIA_API_URL com a URL HTTPS do backend do BrewCraft. O GitHub Pages não hospeda esse backend."
  : "NVIDIA NIM indisponível: o proxy local não está configurado.";

export function getNvidiaBaseUrl(): string {
  if (!NVIDIA_BASE_URL) throw new Error(NVIDIA_UNAVAILABLE_MESSAGE);
  return NVIDIA_BASE_URL;
}

export const DEFAULT_NVIDIA_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b";

export const NVIDIA_MODEL_LABELS: Record<string, string> = {
  "nvidia/nemotron-3.5-lightning-30b-a3b": "Nemotron 3.5 Lightning 30B",
  "nvidia/nemotron-3.5-super-vl-120b-a12b": "Nemotron 3.5 Super VL 120B",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning": "Nemotron 3 Nano Omni 30B Reasoning",
};

export const NVIDIA_KNOWN_MODELS = Object.keys(NVIDIA_MODEL_LABELS) as (keyof typeof NVIDIA_MODEL_LABELS)[];

export type NvidiaModelType = typeof NVIDIA_KNOWN_MODELS[number];

export const isKnownNvidiaModel = (modelName: string): boolean => {
  return NVIDIA_KNOWN_MODELS.includes(modelName as NvidiaModelType);
};

export interface NvidiaError extends Error {
  status?: number;
  statusCode?: number;
  classification?: "AUTH_INVALID" | "RATE_LIMIT" | "MODEL_NOT_FOUND" | "SERVICE_OVERLOAD" | "OTHER";
}

export interface ChatResponse {
  text: string;
  modelUsed: string;
  isFallback: boolean;
}

export async function fetchModels(apiKey: string): Promise<string[]> {
  const baseUrl = getNvidiaBaseUrl();

  if (!apiKey) return [];

  try {
    const response = await fetch(`${baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    if (!response.ok) return [];

    const data = await response.json();
    return data.data?.map((m: { id?: unknown }) => m.id).filter((id: unknown): id is string => typeof id === "string") || [];
  } catch {
    return [];
  }
}

export class NvidiaService {
  private apiKey: string;
  private modelName: string;
  private abortController: AbortController | null = null;

  private mode?: BrewModeId;

  constructor(apiKey: string, modelName: string = DEFAULT_NVIDIA_MODEL, mode?: BrewModeId) {
    this.apiKey = apiKey;
    this.modelName = modelName;
    this.mode = mode;
  }

  setAbortController(controller: AbortController) {
    this.abortController = controller;
  }

  abort() {
    this.abortController?.abort();
  }

  private getHeaders(): Record<string, string> {
    return {
      "Authorization": `Bearer ${this.apiKey}`,
      "Content-Type": "application/json",
    };
  }

  private buildMessages(messages: Message[], context?: unknown): Array<{ role: string; content: string }> {
    const recentMessages = messages.slice(-12);
    const mapped = recentMessages.map((message, index) => {
      const isLastMessage = index === recentMessages.length - 1;
      let text = message.content ?? "";
      
      if (isLastMessage && context !== undefined && context !== null && message.role === "user") {
        text += `\n\nContexto do BrewCraft: ${JSON.stringify(context)}`;
      }

      // NVIDIA NIM uses OpenAI-compatible format: system, user, assistant
      const role = message.role === "system" ? "system" : message.role === "model" ? "assistant" : "user";
      
      return { role, content: text };
    });
    if (!mapped.some(m => m.role === "system")) {
      return [{ role: "system", content: buildBrewCraftSystemPrompt(this.mode) }, ...mapped];
    }
    return mapped;
  }

  private classifyError(error: unknown): NvidiaError["classification"] {
    const err = error as { message?: string; status?: number; statusCode?: number };
    const message = (err.message || "").toUpperCase();
    const status = err.status || err.statusCode;

    if (status === 401 || status === 403 || message.includes("UNAUTHORIZED") || message.includes("INVALID_API_KEY")) {
      return "AUTH_INVALID";
    }

    if (status === 404 || message.includes("MODEL_NOT_FOUND") || message.includes("NOT_FOUND")) {
      return "MODEL_NOT_FOUND";
    }

    if (status === 429 || message.includes("RATE_LIMIT") || message.includes("QUOTA")) {
      return "RATE_LIMIT";
    }

    if (status >= 500 || message.includes("OVERLOADED") || message.includes("SERVICE_UNAVAILABLE") || message.includes("BUSY")) {
      return "SERVICE_OVERLOAD";
    }

    return "OTHER";
  }

  private createHttpError(status: number, responseBody?: string): NvidiaError {
    let message: string;
    if (responseBody && responseBody.trim()) {
      message = responseBody;
    } else {
      switch (status) {
        case 401:
        case 403:
          message = `Erro HTTP ${status}: chave da API NVIDIA inválida ou sem autorização.`;
          break;
        case 404:
          message = "Modelo NVIDIA não encontrado ou não disponível.";
          break;
        case 429:
          message = "Limite de requisições NVIDIA excedido. Aguarde e tente novamente.";
          break;
        default:
          message = status >= 500
            ? "Serviço NVIDIA temporariamente indisponível."
            : `Erro HTTP ${status} ao solicitar NVIDIA NIM.`;
      }
    }

    if (this.apiKey && message.includes(this.apiKey)) {
      message = "Falha ao comunicar com NVIDIA NIM.";
    }

    const error: NvidiaError = new Error(message);
    error.status = status;
    error.statusCode = status;
    error.classification = this.classifyError(error);
    return error;
  }

  private sanitizeError(error: unknown): Error {
    const err = error instanceof Error ? error : new Error("Falha ao comunicar com NVIDIA NIM.");
    const details = `${err.message}\n${err.stack ?? ""}`;

    if (this.apiKey && details.includes(this.apiKey)) {
      return new Error("Falha ao comunicar com NVIDIA NIM.");
    }

    return err;
  }

  private async extractErrorMessage(response: Response): Promise<string | null> {
    try {
      const contentType = response.headers.get("content-type");
      if (contentType?.includes("application/json")) {
        const data = await response.clone().json();
        const msg = data?.error?.message || data?.message;
        if (typeof msg === "string" && msg.trim()) return msg;
      }
      const text = await response.clone().text();
      if (text.trim()) return text.slice(0, 500);
    } catch {
      // Ignore parsing errors
    }
    return null;
  }

  async chat(messages: Message[], context?: unknown, signal?: AbortSignal): Promise<ChatResponse> {
    const baseUrl = getNvidiaBaseUrl();

    if (!this.modelName) {
      throw new Error("Nenhum modelo NVIDIA selecionado. Configure um modelo nas configurações.");
    }

    if (!this.apiKey) {
      throw new Error("Chave da API NVIDIA não configurada.");
    }

    const payload = {
      model: this.modelName,
      messages: this.buildMessages(messages, context),
      temperature: 0.7,
      max_tokens: 4096,
      stream: false,
    };

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: this.getHeaders(),
        body: JSON.stringify(payload),
        signal: signal ?? this.abortController?.signal,
      });

      if (!response.ok) {
        const errorMessage = await this.extractErrorMessage(response);
        throw this.createHttpError(response.status, errorMessage ?? undefined);
      }

      const data = await response.json();
      const text = data.choices?.[0]?.message?.content?.trim() || "";
      
      return {
        text,
        modelUsed: this.modelName,
        isFallback: false,
      };
    } catch (error) {
      const err = this.sanitizeError(error);
      if (err.name === "AbortError" || err.message.includes("aborted")) {
        return { text: "", modelUsed: this.modelName, isFallback: false };
      }
      throw err;
    }
  }

  async chatStream(
    messages: Message[],
    context?: unknown,
    signal?: AbortSignal
  ): Promise<{
    stream: AsyncGenerator<{ text: string }, { modelUsed: string; isFallback: boolean }>;
    modelUsed: string;
    isFallback: boolean;
  }> {
    const baseUrl = getNvidiaBaseUrl();

    if (!this.modelName) {
      throw new Error("Nenhum modelo NVIDIA selecionado. Configure um modelo nas configurações.");
    }

    if (!this.apiKey) {
      throw new Error("Chave da API NVIDIA não configurada.");
    }

    const payload = {
      model: this.modelName,
      messages: this.buildMessages(messages, context),
      temperature: 0.7,
      max_tokens: 4096,
      stream: true,
    };

    const streamGenerator = async function* (
      this: NvidiaService
    ): AsyncGenerator<{ text: string }, { modelUsed: string; isFallback: boolean }> {
      try {
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: this.getHeaders(),
          body: JSON.stringify(payload),
          signal: signal ?? this.abortController?.signal,
        });

        if (!response.ok) {
          const errorMessage = await this.extractErrorMessage(response);
          throw this.createHttpError(response.status, errorMessage ?? undefined);
        }

        const reader = response.body?.getReader();
        if (!reader) {
          throw new Error("Não foi possível ler o stream de resposta.");
        }

        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || !trimmed.startsWith("data: ")) continue;

            const dataStr = trimmed.slice(6).trim();
            if (dataStr === "[DONE]") {
              return { modelUsed: this.modelName, isFallback: false };
            }

            try {
              const parsed = JSON.parse(dataStr);
              const chunkText = parsed.choices?.[0]?.delta?.content || "";
              if (chunkText) {
                yield { text: chunkText };
              }
            } catch {
              // Ignore parsing errors for incomplete chunks
            }
          }
        }

        return { modelUsed: this.modelName, isFallback: false };
      } catch (error) {
        const err = this.sanitizeError(error);
        if (err.name === "AbortError" || err.message.includes("aborted")) {
          return { modelUsed: this.modelName, isFallback: false };
        }
        throw err;
      }
    }.bind(this);

    return {
      stream: streamGenerator(),
      modelUsed: this.modelName,
      isFallback: false,
    };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    if (!this.apiKey) {
      return { ok: false, message: "Chave da API não configurada." };
    }

    if (!this.modelName) {
      return { ok: false, message: "Nenhum modelo selecionado." };
    }

    try {
      const result = await this.chat([
        { role: "user", content: "Olá" }
      ]);
      return { ok: true, message: "Conexão OK" };
    } catch (error) {
      const err = this.sanitizeError(error) as NvidiaError;
      const classification = err.classification || this.classifyError(err);
      
      switch (classification) {
        case "AUTH_INVALID":
          return { ok: false, message: "Chave da API NVIDIA inválida ou sem autorização." };
        case "MODEL_NOT_FOUND":
          return { ok: false, message: `Modelo "${this.modelName}" não encontrado ou não disponível.` };
        case "RATE_LIMIT":
          return { ok: false, message: "Limite de requisições excedido. Aguarde e tente novamente." };
        case "SERVICE_OVERLOAD":
          return { ok: false, message: "Serviço NVIDIA temporariamente indisponível." };
        default:
          return { ok: false, message: err.message || "Falha ao testar conexão." };
      }
    }
  }

  static async fetchModels(apiKey: string): Promise<string[]> {
    return fetchModels(apiKey);
  }
}