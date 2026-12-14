import type { Batch, InventoryItem, Recipe } from "../recipe-calc";
import type { SavedProfile } from "../store";

type CollectionMap = {
  recipes: Recipe;
  batches: Batch;
  inventory: InventoryItem;
};

export type ProfileCategory = "equipamento" | "mostura" | "fermentacao" | "agua" | "estilos";

function createId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Per-test in-memory storage. It never delegates to browser storage or store.ts. */
export class DiagnosticsSandbox {
  readonly id = createId();
  private readonly data = new Map<string, string>();

  readCollection<K extends keyof CollectionMap>(key: K): CollectionMap[K][] {
    const raw = this.data.get(`collection:${key}`);
    if (raw === undefined) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error(`Sandbox collection '${key}' is not an array`);
    return clone(parsed) as CollectionMap[K][];
  }

  writeCollection<K extends keyof CollectionMap>(key: K, value: CollectionMap[K][]): void {
    this.data.set(`collection:${key}`, JSON.stringify(value));
  }

  readProfiles(category: ProfileCategory): SavedProfile[] {
    const raw = this.data.get(`profiles:${category}`);
    if (raw === undefined) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error(`Sandbox profile '${category}' is not an array`);
    return clone(parsed) as SavedProfile[];
  }

  writeProfiles(category: ProfileCategory, profiles: SavedProfile[]): void {
    this.data.set(`profiles:${category}`, JSON.stringify(profiles));
  }

  getSetting<T>(key: string): T | undefined {
    const raw = this.data.get(`setting:${key}`);
    return raw === undefined ? undefined : JSON.parse(raw) as T;
  }

  setSetting<T>(key: string, value: T): void {
    this.data.set(`setting:${key}`, JSON.stringify(value));
  }

  getItem(key: string): string | null {
    return this.data.get(`storage:${key}`) ?? null;
  }

  setItem(key: string, value: string): void {
    this.data.set(`storage:${key}`, value);
  }

  removeItem(key: string): void {
    this.data.delete(`storage:${key}`);
  }

  clear(): void {
    this.data.clear();
  }
}

export class DiagnosticsCapabilityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DiagnosticsCapabilityError";
  }
}

export async function withTemporaryIndexedDB<T>(
  sandboxId: string,
  operation: (database: IDBDatabase) => Promise<T>,
): Promise<T> {
  if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") {
    throw new DiagnosticsCapabilityError(
      "IndexedDB não oferece listagem de bancos; não é possível garantir um nome temporário exclusivo com segurança.",
    );
  }

  const databaseName = `brewcraft-diagnostics-${sandboxId}`;
  const existing = await indexedDB.databases();
  if (existing.some((database) => database.name === databaseName)) {
    throw new DiagnosticsCapabilityError("O identificador temporário já existe; nenhum banco foi aberto ou removido.");
  }

  let createdByThisRun = false;
  let database: IDBDatabase | undefined;
  try {
    database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => {
        createdByThisRun = true;
        request.result.createObjectStore("records", { keyPath: "id" });
      };
      request.onsuccess = () => {
        if (!createdByThisRun) {
          request.result.close();
          reject(new DiagnosticsCapabilityError("O nome temporário foi ocupado concorrentemente."));
          return;
        }
        resolve(request.result);
      };
      request.onerror = () => reject(request.error ?? new Error("Falha ao criar banco temporário."));
      request.onblocked = () => reject(new Error("A criação do banco temporário foi bloqueada."));
    });
    return await operation(database);
  } finally {
    database?.close();
    if (createdByThisRun) {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase(databaseName);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error ?? new Error("Falha ao excluir o banco temporário."));
        request.onblocked = () => reject(new Error("A exclusão do banco temporário foi bloqueada."));
      });
    }
  }
}
