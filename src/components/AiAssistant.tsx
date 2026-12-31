import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Send,
  User,
  Loader2,
  PlusCircle,
  Trash2,
  Image as ImageIcon,
  AlertCircle,
  Mic,
  MicOff,
  Settings2,
  Brain,
  Key,
  Sparkles,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  HelpCircle,
  Save,
  RotateCcw,
  CheckCircle,
  XCircle,
  Eye,
  EyeOff,
  RefreshCw,
  FlaskConical,
  Copy,
  Check,
  Reply,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionInfoButton } from "@/components/SectionInfoButton";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { GeminiService, geminiLimiter, type Message, GEMINI_3_LIVE_MODELS, GEMINI_3_FALLBACK_MODELS, DEFAULT_GEMINI_3_MODEL, supportsImages } from "@/lib/gemini";
import { NvidiaService, NVIDIA_MODEL_LABELS, NVIDIA_KNOWN_MODELS, DEFAULT_NVIDIA_MODEL, NVIDIA_PROXY_AVAILABLE, NVIDIA_UNAVAILABLE_MESSAGE, type NvidiaModelType } from "@/lib/nvidia";
import { loadModelCatalog, selectModelFromCatalog, type ModelCatalog } from "@/lib/model-catalog";
import { loadAiModelRegistry, getModelOptionsForProvider, pickModelForTask, runModelValidation, readRegistryCache, AI_MODEL_REGISTRY_CACHE_KEY, isChatCapable, type AIModelRegistry, type ModelValidationResult } from "@/lib/ai-model-registry";
import { useGeminiLive } from "@/hooks/use-gemini-live";
import { prepareCopilotTurn, proposeRecipeCreate, proposeRecipeUpdate, proposeInventoryAdd, applyProposal, executeCalculator, extractJsonObject, shouldAllowCopilotMutation, proposeDuplicateRecipe, proposeDeleteRecipe, proposeScaleRecipe, proposeCreateBatch, proposeUpdateBatch, proposeCompleteBatch, proposeDeleteBatch, proposeUpdateInventory, proposeDeductInventory, proposeDeleteInventory, proposeCreateProfile, proposeUpdateProfile, proposeDeleteProfile, proposeTimerAction, proposeNavigate, type Proposal } from "@/lib/ai-copilot";
import { BREW_MODES, type BrewModeId } from "@/lib/ai-copilot";
import { MarkdownContent } from "@/components/MarkdownContent";
import { readSettings, saveSettings, useSettings } from "@/lib/settings";
import { useWakeWord } from "@/hooks/useWakeWord";
import { speakText } from "@/lib/wake-word";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  AI_SYNC_ENABLED_STORAGE_KEY,
  getSizeMB,
  readStoredAiChats,
  syncAiChats,
  writeStoredAiChats,
  type ChatSession,
} from "@/lib/cloud-sync";
import { read, write, useInventory, useRecipes, uid, writeProfiles, readProfiles, type SavedProfile } from "@/lib/store";
import { readTimers, saveTimers } from "@/lib/device-persistence";
import { type Recipe, defaultEquipment, recipeStats, type InventoryItem, type HopUse } from "@/lib/recipe-calc";
import { fmt } from "@/lib/store";
import geminiLogo from "../../gemini-svg.svg";
import nvidiaLogo from "../../nvidia.svg";

const GeminiProviderIcon: React.FC<{ className?: string }> = ({ className = "w-5 h-5" }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="geminiStarGrad" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#1C7ED6" />
        <stop offset="45%" stopColor="#4E79F5" />
        <stop offset="75%" stopColor="#8E63F3" />
        <stop offset="100%" stopColor="#D96570" />
      </linearGradient>
    </defs>
    <path
      d="M12 2C12.35 7.25 16.75 11.65 22 12C16.75 12.35 12.35 16.75 12 22C11.65 16.75 7.25 12.35 2 12C7.25 11.65 11.65 7.25 12 2Z"
      fill="url(#geminiStarGrad)"
    />
  </svg>
);

const NvidiaProviderIcon: React.FC<{ className?: string }> = ({ className = "w-5 h-5" }) => (
  <img src={nvidiaLogo} alt="NVIDIA" className={`${className} object-contain`} />
);

function normalizeModelId(id: string): string {
  return id.trim().replace(/^models\//, "");
}


type AiAction = {
  action: "ADD_INVENTORY" | "CREATE_RECIPE" | "UPDATE_RECIPE" | "UPDATE_SETTING";
  payload: Record<string, unknown>;
  message: string;
};

const parseRecipeMarkdown = (content: string) => {
  const trimmed = (content ?? "").trim();
  if (!trimmed) return null;

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch) {
    const jsonText = fenceMatch[1].trim();
    const before = trimmed.slice(0, fenceMatch.index ?? 0).trim();
    const after = trimmed.slice((fenceMatch.index ?? 0) + fenceMatch[0].length).trim();

    try {
      return {
        recipe: JSON.parse(jsonText),
        explanation: [before, after].filter(Boolean).join("\n\n") || "Receita pronta para importação.",
      };
    } catch {
      return null;
    }
  }

  const jsonMatch = trimmed.match(/(\{[\s\S]*\})/);
  if (!jsonMatch) return null;

  try {
    return {
      recipe: JSON.parse(jsonMatch[1]),
      explanation: trimmed.replace(jsonMatch[1], "").trim() || "Receita pronta para importação.",
    };
  } catch {
    return null;
  }
};

const parseAiAction = (content: string): AiAction | null => {
  const trimmed = (content ?? "").trim();
  if (!trimmed) return null;

  const candidates: string[] = [];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced) candidates.push(fenced[1].trim());

  if (trimmed.startsWith("{")) {
    candidates.push(trimmed);
  } else {
    const jsonMatch = trimmed.match(/\{[\s\S]*\}/);
    if (jsonMatch) candidates.push(jsonMatch[0]);
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && typeof parsed.action === "string" && typeof parsed.message === "string") {
        return {
          action: parsed.action,
          payload: parsed.payload && typeof parsed.payload === "object" ? parsed.payload : {},
          message: parsed.message,
        };
      }
    } catch {
      // Ignore malformed JSON and continue searching.
    }
  }

  return null;
};

const MODEL_LABELS: Record<string, string> = {
  "gemini-3.6-flash": "Gemini 3.6 Flash",
  "gemini-3.7-flash": "Gemini 3.7 Flash",
  "gemini-3.5-flash": "Gemini 3.5 Flash",
  "gemini-3.5-flash-lite": "Gemini 3.5 Flash Lite",
  "gemini-3.1-flash-lite": "Gemini 3.1 Flash Lite",
  "gemini-3.8-flash": "Gemini 3.8 Flash",
  "gemini-3.8-live": "Gemini 3.8 Live",
  "gemini-3.8-live-extended-thinking": "Gemini 3.8 Live Extended Thinking",
  ...NVIDIA_MODEL_LABELS,
};

const GEMINI_MODEL_OPTIONS = [
  ...GEMINI_3_LIVE_MODELS,
  ...GEMINI_3_FALLBACK_MODELS.filter(m => !(GEMINI_3_LIVE_MODELS as readonly string[]).includes(m)),
] as const;

let activeConversation: { messages: Message[]; chatId: string | null } = {
  messages: [],
  chatId: null,
};

const ApiKeySetupCard: React.FC<{
  currentKey: string;
  onSave: (key: string) => void;
  onTest: (key: string) => Promise<void>;
  onClose: () => void;
  testing: boolean;
  showTutorial: boolean;
  onToggleTutorial: () => void;
  provider: "gemini" | "nvidia";
}> = ({ currentKey, onSave, onTest, onClose, testing, showTutorial, onToggleTutorial, provider }) => {
  const [key, setKey] = useState(currentKey);
  const [saved, setSaved] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const initialKey = currentKey;

  const providerLabel = provider === "gemini" ? "Gemini" : "NVIDIA";
  const placeholder = provider === "gemini" ? "Cole sua chave API aqui (ex: AIza...)" : "Cole sua chave API aqui (ex: nvapi-...)";
  const tutorialTitle = provider === "gemini" ? "Passo a passo para criar sua chave da API Gemini" : "Passo a passo para criar sua chave da API NVIDIA";
  const tutorialSteps: Array<{ title: string; desc: React.ReactNode }> = provider === "gemini" ? [
    {
      title: "Acesse o Google AI Studio",
      desc: (
        <>
          Entre em{" "}
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="text-primary underline hover:text-primary/80 inline-flex items-center gap-1">
            aistudio.google.com/apikey <ExternalLink className="w-3 h-3" />
          </a>
        </>
      ),
    },
    { title: "Faça login com sua conta Google", desc: "Use a mesma conta que deseja associar à chave da API." },
    { title: 'Clique em "Create API Key" (Criar chave da API)', desc: 'Escolha "Create API key in new project" ou selecione um projeto existente.' },
    {
      title: "Copie a chave gerada",
      desc: (
        <>
          A chave começa com <code className="bg-muted px-1 rounded">AIza...</code>. Copie e cole no campo acima.
        </>
      ),
    },
    {
      title: "(Opcional) Ative o faturamento para cotas maiores",
      desc: (
        <>
          No{" "}
          <a href="https://console.cloud.google.com/billing" target="_blank" rel="noopener noreferrer" className="text-primary underline hover:text-primary/80 inline-flex items-center gap-1">
            Google Cloud Console <ExternalLink className="w-3 h-3" />
          </a>
          , ative o faturamento no projeto para aumentar os limites de requisições por minuto.
        </>
      ),
    },
  ] : [
    {
      title: "Acesse o NVIDIA NGC",
      desc: (
        <>
          Entre em{" "}
          <a href="https://ngc.nvidia.com/" target="_blank" rel="noopener noreferrer" className="text-primary underline hover:text-primary/80 inline-flex items-center gap-1">
            ngc.nvidia.com <ExternalLink className="w-3 h-3" />
          </a>
        </>
      ),
    },
    { title: "Faça login ou crie uma conta NVIDIA", desc: "Use sua conta NVIDIA para acessar o catálogo de modelos." },
    { title: "Vá para API Keys", desc: 'No menu do usuário, selecione "API Keys" ou acesse diretamente a seção de chaves.' },
    { title: "Crie uma nova chave", desc: 'Clique em "Generate API Key" e dê um nome descritivo para a chave.' },
    {
      title: "Copie a chave gerada",
      desc: (
        <>
          A chave começa com <code className="bg-muted px-1 rounded">nvapi-...</code>. Copie e cole no campo acima.
        </>
      ),
    },
  ];

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSave = () => {
    if (key.trim()) {
      onSave(key.trim());
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    }
  };

  const handleTest = async () => {
    if (key.trim()) {
      await onTest(key.trim());
    }
  };

  const hasChanges = key !== initialKey;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSave();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.select();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm animate-fade-in" onClick={onClose}>
      <div className="relative w-[92vw] max-w-lg sm:max-w-2xl lg:max-w-3xl max-h-[90vh] overflow-y-auto bg-background rounded-2xl border border-primary/20 shadow-2xl animate-slide-in" onClick={(e) => e.stopPropagation()}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute top-3 right-3 z-10 h-8 w-8"
          onClick={onClose}
          aria-label="Fechar"
        >
          <XCircle className="w-5 h-5 text-muted-foreground hover:text-foreground" />
        </Button>
        <Card className="border-transparent bg-transparent shadow-none">
          <CardContent className="p-4 sm:p-5">
            <div className="flex items-start gap-3 sm:gap-4">
              <div className="flex-shrink-0 w-11 h-11 rounded-xl bg-primary/15 flex items-center justify-center">
                {provider === "gemini" ? (
                  <GeminiProviderIcon className="w-7 h-7" />
                ) : (
                  <NvidiaProviderIcon className="w-7 h-7" />
                )}
              </div>
              <div className="flex-1 min-w-0 pr-6">
                <h3 className="text-lg font-semibold text-foreground">
                  {initialKey ? `Trocar chave da API ${providerLabel}` : `Chave da API ${providerLabel} necessária`}
                </h3>
                <p className="text-sm text-muted-foreground mt-1">
                  {initialKey
                    ? `Insira a nova chave da API do ${providerLabel}. A chave atual será substituída.`
                    : `Insira sua chave da API do ${providerLabel} para usar o assistente de IA.`}
                  {provider === "nvidia"
                    ? " A chave é armazenada localmente e enviada à NVIDIA pelo proxy local somente durante npm run dev."
                    : " A chave é salva localmente no seu navegador e sincronizada com seu Dropbox (se configurado)."}
                </p>
                <div className="mt-3 flex flex-col sm:flex-row gap-2.5">
                  <div className="flex-1 min-w-0 relative">
                    <Input
                      ref={inputRef}
                      type={showKey ? "text" : "password"}
                      value={key}
                      onChange={(e) => setKey(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder={placeholder}
                      className={key ? "pr-20" : "pr-3"}
                      disabled={testing}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    {key && (
                      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5 bg-background/80 rounded">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setShowKey(!showKey)}
                          aria-label={showKey ? "Ocultar chave" : "Mostrar chave"}
                          className="h-7 w-7"
                        >
                          {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setKey("")}
                          aria-label="Limpar chave"
                          className="h-7 w-7"
                        >
                          <XCircle className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                  <Button
                    onClick={handleSave}
                    disabled={!key.trim() || testing || !hasChanges}
                    className="whitespace-nowrap shrink-0"
                  >
                    {saved ? (
                      <>
                        <CheckCircle className="w-4 h-4 mr-2" />
                        Salvo
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4 mr-2" />
                        Salvar chave
                      </>
                    )}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={handleTest}
                    disabled={!key.trim() || testing}
                    className="whitespace-nowrap shrink-0"
                  >
                    {testing ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Testando...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 mr-2" />
                        Testar
                      </>
                    )}
                  </Button>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={onToggleTutorial}
                    className="gap-1"
                  >
                    <HelpCircle className="w-4 h-4" />
                    {showTutorial ? "Ocultar tutorial" : "Como criar uma chave"}
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {provider === "nvidia"
                      ? "NVIDIA NIM exige o proxy local, disponível somente durante npm run dev."
                      : "A chave nunca sai do seu navegador, exceto para sincronização criptografada no seu Dropbox."}
                  </span>
                </div>
              </div>
            </div>

            {showTutorial && (
              <div className="mt-4 p-3.5 bg-muted/50 rounded-xl border animate-fade-in">
                <h4 className="font-medium mb-2.5 flex items-center gap-2 text-sm">
                  <Sparkles className="w-4 h-4" />
                  {tutorialTitle}
                </h4>
                <ol className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm text-muted-foreground">
                  {tutorialSteps.map((step, idx) => (
                    <li key={idx} className="flex gap-2.5 min-w-0">
                      <span className="flex-shrink-0 w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs flex items-center justify-center font-medium">{idx + 1}</span>
                      <div className="min-w-0 break-words">
                        <p className="font-medium text-foreground">{step.title}</p>
                        <p className="text-xs leading-relaxed">{step.desc}</p>
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="mt-3 p-2.5 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-800/50 rounded-lg">
                  <p className="text-xs text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    Não compartilhe sua chave da API publicamente. Ela dá acesso à sua cota e pode gerar custos.
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

const ModelSelector: React.FC<{
  model: string;
  onChange: (model: string) => void;
  provider: "gemini" | "nvidia";
  options: readonly string[];
}> = ({ model, onChange, provider, options }) => {
  const renderIcon = (sizeClass: string) =>
    provider === "gemini" ? (
      <GeminiProviderIcon className={`${sizeClass} shrink-0`} />
    ) : (
      <NvidiaProviderIcon className={`${sizeClass} shrink-0`} />
    );
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <Select value={model} onValueChange={onChange}>
        <SelectTrigger className="h-9 w-[220px] sm:w-[240px] shrink-0 text-xs font-medium gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {renderIcon("w-4 h-4 shrink-0")}
            <span className="truncate">{MODEL_LABELS[model] || model}</span>
          </div>
        </SelectTrigger>
        <SelectContent align="end" className="max-h-72">
          {options.map((raw) => {
            const m = normalizeModelId(raw);
            return (
            <SelectItem key={m} value={m} className="text-xs py-2 cursor-pointer">
              <div className="flex items-center gap-2">
                {renderIcon("w-3.5 h-3.5")}
                <span>{MODEL_LABELS[m] || m}</span>
              </div>
            </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
    </div>
  );
};

const KeyManagementButton: React.FC<{
  apiKey: string;
  provider: "gemini" | "nvidia";
  onChangeKey: () => void;
  onTestKey: () => Promise<void>;
  testing: boolean;
  showKeySetup: boolean;
}> = ({ apiKey, provider, onChangeKey, onTestKey, testing, showKeySetup }) => {
  const providerLabel = provider === "gemini" ? "Gemini" : "NVIDIA";
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            onClick={onChangeKey}
            className="gap-2 transition-colors h-9 whitespace-nowrap shrink-0"
            aria-label={provider === "nvidia" ? "Chave API NVIDIA" : `Gerenciar chave da API ${providerLabel}`}
            title={provider === "nvidia" ? "Chave API NVIDIA" : `Gerenciar chave da API ${providerLabel}`}
          >
            <Key className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">API Key</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="center">
          <p className="text-xs">Gerenciar chave da API {providerLabel}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export default function AiAssistant() {
  const navigate = useNavigate();
  const [messages, setMessages] = useState<Message[]>(() => activeConversation.messages);
  const [history, setHistory] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(() => activeConversation.chatId);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [cloudSyncEnabled, setCloudSyncEnabled] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(AI_SYNC_ENABLED_STORAGE_KEY) === "true";
  });
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [brewMode, setBrewMode] = useState<BrewModeId>("consultor");
  const [retryMessage, setRetryMessage] = useState<{ text: string; image?: string } | null>(null);
  const [actualModelUsed, setActualModelUsed] = useState<string | null>(null);
  const [fallbackOccurred, setFallbackOccurred] = useState(false);
  const [liveModel, setLiveModel] = useState<string>("gemini-3.8-live");
  const [pendingProposal, setPendingProposal] = useState<Proposal | null>(null);
  const [proposalError, setProposalError] = useState<string | null>(null);
  const [showKeyTutorial, setShowKeyTutorial] = useState(false);
  const [keyModalDismissed, setKeyModalDismissed] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [showProviderSelector, setShowProviderSelector] = useState(false);
  const [isLoadingSecondOpinion, setIsLoadingSecondOpinion] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [replyTo, setReplyTo] = useState<{ index: number; role: Message["role"]; preview: string } | null>(null);

  const handleSecondOpinion = async () => {
    // Quando o provedor ativo é NVIDIA, a segunda opinião consulta o Gemini.
    if (aiProvider === "nvidia") {
      if (!settings.geminiApiKey) {
        toast({ title: "2ª opinião indisponível", description: "Configure a chave da API Gemini para usar a segunda opinião.", variant: "destructive" });
        return;
      }
      if (isLoadingSecondOpinion) return;
      const lastUserIdx = messages.map((m, i) => (m.role === "user" ? i : -1)).filter((i) => i >= 0).pop();
      if (lastUserIdx === undefined || lastUserIdx < 0) return;
      const lastUser = messages[lastUserIdx];
      if (!lastUser || lastUser.role !== "user") return;
      const turnPlan = prepareCopilotTurn(
        lastUser.content,
        messages.slice(0, lastUserIdx + 1),
        { getRecipes: () => recipes, getInventory: () => inventory, getSettings: () => readSettings() },
        { hasImage: false, currentUserMessage: lastUser },
      );
      if (!turnPlan.messagesForModel || turnPlan.messagesForModel.length === 0) return;
      setIsLoadingSecondOpinion(true);
      try {
        const { GeminiService } = await import("@/lib/gemini");
        const gemini = new GeminiService(settings.geminiApiKey, DEFAULT_GEMINI_3_MODEL, brewMode);
        const response = await gemini.chat(turnPlan.messagesForModel, turnPlan.context);
        const text = response.text.trim();
        if (!text) {
          toast({ title: "Resposta vazia da 2ª opinião", variant: "destructive" });
          return;
        }
        const chatId = activeChatId ?? uid();
        const updated = [...messages, { role: "model" as const, content: `**Segunda Opinião (Gemini)**\n${text}` }];
        setMessages(updated);
        persistChatHistory(updated, chatId);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Erro na segunda opinião.";
        toast({ title: "Erro na 2ª opinião (Gemini)", description: message, variant: "destructive" });
      } finally {
        setIsLoadingSecondOpinion(false);
      }
      return;
    }

    // Quando o provedor ativo é Gemini, a segunda opinião consulta a NVIDIA (comportamento original).
    if (!secondOpinionModel) return;
    if (!settings.nvidiaApiKey) {
      toast({ title: "2ª opinião indisponível", description: "Configure a chave da API NVIDIA para usar a segunda opinião.", variant: "destructive" });
      return;
    }
    if (!NVIDIA_PROXY_AVAILABLE) {
      toast({ title: "2ª opinião indisponível", description: NVIDIA_UNAVAILABLE_MESSAGE, variant: "destructive" });
      return;
    }
    if (isLoadingSecondOpinion) return;
    const lastUserIdx = messages.map((m, i) => (m.role === "user" ? i : -1)).filter((i) => i >= 0).pop();
    if (lastUserIdx === undefined || lastUserIdx < 0) return;
    const lastUser = messages[lastUserIdx];
    if (!lastUser || lastUser.role !== "user") return;
    const turnPlan = prepareCopilotTurn(
      lastUser.content,
      messages.slice(0, lastUserIdx + 1),
      { getRecipes: () => recipes, getInventory: () => inventory, getSettings: () => readSettings() },
      { hasImage: false, currentUserMessage: lastUser },
    );
    if (!turnPlan.messagesForModel || turnPlan.messagesForModel.length === 0) return;
    setIsLoadingSecondOpinion(true);
    try {
      const { NvidiaService } = await import("@/lib/nvidia");
      const nvidia = new NvidiaService(settings.nvidiaApiKey, secondOpinionModel.id, brewMode);
      const response = await nvidia.chat(turnPlan.messagesForModel, turnPlan.context);
      const text = response.text.trim();
      if (!text) {
        toast({ title: "Resposta vazia da 2ª opinião", variant: "destructive" });
        return;
      }
      const chatId = activeChatId ?? uid();
      const updated = [...messages, { role: "model" as const, content: `**Segunda Opinião (NVIDIA)**\n${text}` }];
      setMessages(updated);
      persistChatHistory(updated, chatId);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erro na segunda opinião.";
      toast({ title: "Erro na 2ª opinião (NVIDIA)", description: message, variant: "destructive" });
    } finally {
      setIsLoadingSecondOpinion(false);
    }
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const sendLockRef = useRef(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const { toast } = useToast();
  const [recipes, setRecipes] = useRecipes();
  const [inventory, setInventory] = useInventory();
  const [settings, saveSettingsHook] = useSettings();
  const wakeWord = useWakeWord((command) => {
    void handleSend(undefined, command);
  });
  const voiceReplyEnabled = settings.voiceReplyEnabled === true;
  useEffect(() => {
    if (!voiceReplyEnabled) return;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m?.role === "model" && (m.content ?? "").trim()) {
        speakText(m.content);
        break;
      }
    }
  }, [messages, voiceReplyEnabled]);

  const aiProvider = settings.aiProvider || "gemini";
  const apiKey = aiProvider === "gemini"
    ? (settings.geminiApiKey || "")
    : settings.nvidiaApiKey;
  const selectedModel = aiProvider === "gemini"
    ? normalizeModelId(settings.geminiModel || DEFAULT_GEMINI_3_MODEL)
    : normalizeModelId(settings.nvidiaModel || DEFAULT_NVIDIA_MODEL);

  const [modelCatalog, setModelCatalog] = useState<ModelCatalog | null>(null);
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [testingModels, setTestingModels] = useState(false);
  const [aiModelRegistry, setAiModelRegistry] = useState<AIModelRegistry | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadModelCatalog({
      geminiApiKey: settings.geminiApiKey || "",
      nvidiaApiKey: settings.nvidiaApiKey || "",
    })
      .then((catalog) => { if (!cancelled) setModelCatalog(catalog); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [settings.geminiApiKey, settings.nvidiaApiKey]);

  useEffect(() => {
    let cancelled = false;
    loadAiModelRegistry({
      geminiApiKey: settings.geminiApiKey || "",
      nvidiaApiKey: settings.nvidiaApiKey || "",
    })
      .then((registry) => { if (!cancelled) setAiModelRegistry(registry); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [settings.geminiApiKey, settings.nvidiaApiKey]);

  const autoLoadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!aiModelRegistry) return;
    const providerKey = aiProvider === "gemini" ? (settings.geminiApiKey || "") : (settings.nvidiaApiKey || "");
    if (!providerKey) return;
    if (aiModelRegistry.models.some((m) => m.provider === aiProvider)) return;
    const marker = `${aiProvider}:${providerKey}`;
    if (autoLoadedRef.current === marker) return;
    autoLoadedRef.current = marker;
    let cancelled = false;
    loadAiModelRegistry({
      geminiApiKey: settings.geminiApiKey || "",
      nvidiaApiKey: settings.nvidiaApiKey || "",
    })
      .then((registry) => { if (!cancelled) setAiModelRegistry(registry); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [aiModelRegistry, aiProvider, settings.geminiApiKey, settings.nvidiaApiKey]);

  const modelOptions = useMemo(
    () => (aiModelRegistry ? getModelOptionsForProvider(aiModelRegistry, aiProvider) : []),
    [aiModelRegistry, aiProvider]
  );

  useEffect(() => {
    if (modelOptions.length === 0) return;
    const normalizedOptions = modelOptions.map((m) => normalizeModelId(m));
    if (!selectedModel || !normalizedOptions.includes(selectedModel)) {
      const next = normalizedOptions[0];
      if (next) {
        saveSettingsHook(aiProvider === "gemini" ? { geminiModel: next } : { nvidiaModel: next });
      }
    }
  }, [modelOptions, selectedModel, aiProvider, saveSettingsHook]);
  const secondOpinionModel = aiModelRegistry
    ? pickModelForTask("second-opinion", aiModelRegistry)
    : null;
  const showSecondOpinion = aiProvider === "nvidia"
    ? Boolean(settings.geminiApiKey)
    : Boolean(secondOpinionModel && settings.nvidiaApiKey);

  const refreshModelCatalog = useCallback(async () => {
    setRefreshingModels(true);
    try {
      const catalog = await loadModelCatalog({
        force: true,
        geminiApiKey: settings.geminiApiKey || "",
        nvidiaApiKey: settings.nvidiaApiKey || "",
      });
      setModelCatalog(catalog);
    } finally {
      setRefreshingModels(false);
    }
  }, [settings.geminiApiKey, settings.nvidiaApiKey]);

  const MODEL_TEST_TIMEOUT_MS = 15000;

  const withModelTestTimeout = async (
    promise: Promise<ModelValidationResult>,
    timeoutMs: number,
  ): Promise<ModelValidationResult | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const handleTestModels = async () => {
    if (!aiModelRegistry) return;
    const apiKey = aiProvider === "gemini" ? (settings.geminiApiKey || "") : (settings.nvidiaApiKey || "");
    if (!apiKey) {
      toast({ title: "Teste de modelos", description: "Configure a chave da API do provedor ativo primeiro.", variant: "destructive" });
      return;
    }
    setTestingModels(true);
    try {
      const models = aiModelRegistry.models.filter((m) => m.provider === aiProvider && isChatCapable(m) && m.status === "discovered");
      for (const m of models) {
        const controller = new AbortController();
        const abortTimer = setTimeout(() => controller.abort(), MODEL_TEST_TIMEOUT_MS);
        try {
          const result = await withModelTestTimeout(
            runModelValidation({ provider: m.provider, modelId: m.id, apiKey, signal: controller.signal }),
            MODEL_TEST_TIMEOUT_MS,
          );
          if (!result) {
            const registry = readRegistryCache();
            const target = registry?.models.find((mm) => mm.id === m.id && mm.provider === m.provider);
            if (target) {
              target.status = "network_error";
              target.validation = {
                ok: false,
                status: "network_error",
                error: "Timeout: modelo excedeu 15s",
                model: target.id,
                provider: target.provider,
                testedAt: Date.now(),
              };
            }
          }
        } finally {
          clearTimeout(abortTimer);
        }
      }
      const registry = readRegistryCache();
      if (registry) setAiModelRegistry(registry);
      const total = registry?.models.length ?? 0;
      const okCount = registry?.models.filter((m) => m.status === "tested_ok").length ?? 0;
      const failures = registry?.models.filter((m) => m.status !== "tested_ok") ?? [];
      const failureSummary = failures
        .map((m) => {
          const v = m.validation;
          const httpPart = v?.httpStatus ? ` (HTTP ${v.httpStatus})` : "";
          const errPart = v?.error ? ` — ${v.error}` : "";
          return `${m.id}: ${m.status}${httpPart}${errPart}`;
        })
        .join("; ");
      const description = okCount > 0
        ? `${okCount} modelo(s) testados com sucesso${failures.length > 0 ? `; falhas: ${failureSummary}` : ""}`
        : `Nenhum modelo passou. Falhas: ${failureSummary}`;
      toast({ title: "Testes de modelos concluídos", description });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erro ao testar modelos.";
      toast({ title: "Erro ao testar modelos", description: message, variant: "destructive" });
    } finally {
      setTestingModels(false);
    }
  };

  const resetModelRegistry = async () => {
    try {
      localStorage.removeItem(AI_MODEL_REGISTRY_CACHE_KEY);
    } catch {
      // ignore storage errors
    }
    setAiModelRegistry(null);
    const registry = await loadAiModelRegistry({
      geminiApiKey: settings.geminiApiKey || "",
      nvidiaApiKey: settings.nvidiaApiKey || "",
    });
    setAiModelRegistry(registry);
  };

  useEffect(() => {
    if (!modelCatalog || modelOptions.length === 0) return;
    if (selectedModel && modelOptions.includes(selectedModel)) return;
    const list = modelCatalog[aiProvider].map((m) => normalizeModelId(m));
    if (selectedModel && list.includes(selectedModel)) return;
    const next = selectModelFromCatalog(modelCatalog, aiProvider, selectedModel ?? undefined);
    if (next) {
      const normalized = normalizeModelId(next);
      if (list.includes(normalized)) {
        saveSettingsHook(aiProvider === "gemini" ? { geminiModel: normalized } : { nvidiaModel: normalized });
      }
    }
  }, [modelCatalog, selectedModel, aiProvider, modelOptions, saveSettingsHook]);

  const live = useGeminiLive({
    apiKey: aiProvider === "gemini" ? (apiKey || "") : "",
    model: liveModel,
    onResponse: (text) => {},
    onError: (err) => {
      toast({
        title: "Erro no Gemini Live",
        description: err.message,
        variant: "destructive",
      });
    }
  });
  const totalHistorySizeMB = history.reduce((total, chat) => total + Number(getSizeMB(chat)), 0);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
    scrollToBottom();
  }, [messages, isLoading]);

  useEffect(() => {
    localStorage.setItem(AI_SYNC_ENABLED_STORAGE_KEY, String(cloudSyncEnabled));
  }, [cloudSyncEnabled]);

  useEffect(() => {
    const savedChats = readStoredAiChats();
    setHistory(savedChats);
  }, []);

  useEffect(() => {
    activeConversation = { messages, chatId: activeChatId };
  }, [messages, activeChatId]);

  useEffect(() => {
    if (isHistoryOpen && cloudSyncEnabled) {
      void (async () => {
        await syncAiChats();
        setHistory(readStoredAiChats());
      })();
    }
  }, [isHistoryOpen, cloudSyncEnabled]);

  // Limpar imagem selecionada ao trocar para NVIDIA (não suporta imagens)
  useEffect(() => {
    if (aiProvider === "nvidia" && selectedImage) {
      setSelectedImage(null);
    }
  }, [aiProvider, selectedImage]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      recognitionRef.current?.stop();
    };
  }, []);

  const toggleRecording = () => {
    if (typeof window === "undefined") return;

    type SpeechRecognitionInstance = {
      lang: string;
      interimResults: boolean;
      continuous: boolean;
      onresult?: ((event: {
        resultIndex: number;
        results: ArrayLike<{
          isFinal: boolean;
          0: { transcript: string };
        }>;
      }) => void) | null;
      onend?: (() => void) | null;
      onerror?: ((event: { error?: string }) => void) | null;
      start: () => void;
      stop: () => void;
    };

    const SpeechRecognition =
      (window as Window & {
        SpeechRecognition?: new () => SpeechRecognitionInstance;
        webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
      }).SpeechRecognition ||
      (window as Window & {
        SpeechRecognition?: new () => SpeechRecognitionInstance;
        webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
      }).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      toast({
        title: "Microfone não suportado",
        description: "Seu navegador não oferece suporte para reconhecimento de voz.",
        variant: "destructive",
      });
      return;
    }

    if (isRecording && recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
      setIsRecording(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "pt-BR";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let interimTranscript = "";
      let finalTranscript = "";

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        } else {
          interimTranscript += event.results[i][0].transcript;
        }
      }

      if (finalTranscript) {
        setInput((prev) => prev + (prev.length > 0 ? " " : "") + finalTranscript.trim());
      }
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setIsRecording(false);
    };
    recognition.onerror = () => {
      recognitionRef.current = null;
      setIsRecording(false);
    };

    recognitionRef.current = recognition;
    setIsRecording(true);
    recognition.start();
  };

  const persistChatHistory = useCallback((nextMessages: Message[], chatIdOverride?: string) => {
    const sessionId = chatIdOverride ?? activeChatId ?? uid();
    const firstUserMessage = nextMessages.find((message) => message.role === "user")?.content?.trim();
    const title = (firstUserMessage && firstUserMessage.length > 0 ? firstUserMessage : "Nova conversa")
      .replace(/\s+/g, " ")
      .slice(0, 48);

    const nextSession: ChatSession = {
      id: sessionId,
      title,
      messages: nextMessages,
      updatedAt: new Date().toISOString(),
    };

    setActiveChatId(sessionId);
    setHistory((prev) => {
      const existing = prev.some((session) => session.id === sessionId);
      const nextHistory = existing
        ? prev.map((session) => (session.id === sessionId ? nextSession : session))
        : [nextSession, ...prev];
      writeStoredAiChats(nextHistory);
      return nextHistory;
    });
  }, [activeChatId]);

  const retryLastRequest = () => {
    if (!retryMessage) return;
    setInput(retryMessage.text);
    // NVIDIA não suporta imagens - não restaurar imagem ao tentar novamente
    setSelectedImage(aiProvider === "nvidia" ? null : (retryMessage.image ?? null));
    window.setTimeout(() => {
      void handleSend();
    }, 0);
  };

  const handleSaveKey = useCallback((key: string) => {
    if (aiProvider === "gemini") {
      saveSettingsHook({ geminiApiKey: key });
    } else {
      saveSettingsHook({ nvidiaApiKey: key });
    }
    setShowKeyTutorial(false);
    setKeyModalDismissed(false);
    toast({ title: "Chave salva", description: "Sua chave da API foi salva e sincronizada." });
  }, [saveSettingsHook, toast, aiProvider]);

  const handleTestKey = useCallback(async (key?: string) => {
    const keyToTest = key || apiKey;
    if (!keyToTest) return;
    setTestingKey(true);
    try {
      if (aiProvider === "gemini") {
        const { GeminiService } = await import("@/lib/gemini");
        const gemini = new GeminiService(keyToTest);
        await gemini.chat([{ role: "user", content: "Olá" }], undefined, new AbortController().signal);
        toast({ title: "Conexão OK", description: "A chave da API está funcionando corretamente." });
      } else {
        const { NvidiaService } = await import("@/lib/nvidia");
        const nvidia = new NvidiaService(keyToTest, selectedModel);
        const result = await nvidia.testConnection();
        if (result.ok) {
          toast({ title: "Conexão OK", description: result.message });
        } else {
          throw new Error(result.message);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao testar chave";
      toast({ title: "Erro na conexão", description: message, variant: "destructive" });
      throw error;
    } finally {
      setTestingKey(false);
    }
  }, [apiKey, selectedModel, aiProvider, toast]);

  const handleChangeKey = useCallback(() => {
    setShowKeyTutorial(true);
  }, []);

  const copyMessage = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(index);
      window.setTimeout(() => setCopiedIndex(null), 1800);
    } catch {
      toast({ title: "Erro ao copiar", description: "Não foi possível copiar a mensagem para a área de transferência.", variant: "destructive" });
    }
  };

  const handleSend = async (event?: React.FormEvent<HTMLFormElement>, overrideText?: string) => {
    event?.preventDefault();

    if (aiProvider === "nvidia" && !NVIDIA_PROXY_AVAILABLE) {
      toast({ title: "NVIDIA NIM indisponível", description: NVIDIA_UNAVAILABLE_MESSAGE, variant: "destructive" });
      return;
    }

    if (isRecording) {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setIsRecording(false);
    }

    if (!apiKey) {
      setKeyModalDismissed(false);
      setShowKeyTutorial(true);
      toast({
        title: "API Key não configurada",
        description: `Insira sua chave da API ${aiProvider === "gemini" ? "Gemini" : "NVIDIA"} para usar o assistente.`,
      });
      return;
    }

    let currentText = (overrideText ?? input).trim();
    if (replyTo) {
      const label = replyTo.role === "user" ? "você" : "Assistente IA";
      const quoted = replyTo.preview.split("\n").map((line) => `> ${line}`).join("\n");
      currentText = `[Respondendo a ${label}]\n${quoted}\n\n${currentText}`;
    }
    if (!currentText && !selectedImage) return;

    // NVIDIA não suporta imagens - bloquear envio
    if (selectedImage && aiProvider === "nvidia") {
      toast({
        title: "Imagem não suportada",
        description: "Os modelos NVIDIA NIM não aceitam entrada de imagens. A imagem será ignorada.",
        variant: "default",
      });
      // Não retorna - continua só com o texto
    } else if (selectedImage && aiProvider === "gemini" && !supportsImages(selectedModel)) {
      toast({
        title: "Imagem ignorada",
        description: `O modelo ${selectedModel} não suporta imagens. Selecione um modelo multimodal (gemini-3.6-flash, gemini-3.5-flash, gemini-3.7-flash, gemini-3.8-flash ou gemini-3.8-live) para enviar imagens.`,
        variant: "default",
      });
    }

    if (isLoading || sendLockRef.current) {
      toast({ title: "Envio em andamento", description: "Aguarde a resposta atual antes de enviar outra mensagem." });
      return;
    }
    if (aiProvider === "gemini") {
      const waitMs = geminiLimiter.waitTime();
      if (waitMs > 0) {
        toast({ title: "Aguarde um instante", description: `Para não estourar o limite da IA, envie novamente em ${Math.ceil(waitMs / 1000)}s.` });
        return;
      }
    }
    sendLockRef.current = true;

    // NVIDIA não suporta imagens - não incluir no payload
    const currentImage = aiProvider === "nvidia" ? undefined : (selectedImage || undefined);
    const userMessage: Message = {
      role: "user",
      content: currentText || input,
      image: currentImage,
    };

    setRetryMessage({
      text: currentText || input,
      image: currentImage,
    });

    const nextAbortController = new AbortController();
    abortControllerRef.current = nextAbortController;
    const currentChatId = activeChatId ?? uid();
    const emptyAssistantMessage: Message = { role: "model", content: "" };
    const nextMessages = [...messages, userMessage, emptyAssistantMessage];

    setMessages(nextMessages);
    persistChatHistory(nextMessages, currentChatId);
    setInput("");
    setSelectedImage(null);
    setReplyTo(null);
    setPendingProposal(null);
    setProposalError(null);
    setIsLoading(true);
    setFallbackOccurred(false);
    setActualModelUsed(null);

    try {
      let streamResult: { stream: AsyncGenerator<{ text: string }, { modelUsed: string; isFallback: boolean }>; modelUsed: string; isFallback: boolean };
      let streamedText = "";

      if (aiProvider === "gemini") {
        const { GeminiService } = await import("@/lib/gemini");
        const gemini = new GeminiService(apiKey, selectedModel, brewMode);

        const turnPlan = prepareCopilotTurn(
          currentText,
          messages,
          {
            getRecipes: () => recipes,
            getInventory: () => inventory,
            getSettings: () => readSettings(),
          },
          { hasImage: Boolean(currentImage), currentUserMessage: userMessage },
        );

        streamResult = await gemini.chatStream(
          turnPlan.messagesForModel,
          turnPlan.context,
          nextAbortController.signal,
        );

        setActualModelUsed(streamResult.modelUsed);
        setFallbackOccurred(streamResult.isFallback);

        if (!streamResult || !streamResult.stream) {
          throw new Error("Resposta de streaming indisponível.");
        }

        for await (const chunk of streamResult.stream) {
          const chunkText = chunk.text;
          if (!chunkText) continue;

          streamedText += chunkText;

          setMessages((prev) => {
            const next = [...prev];
            const lastIndex = next.length - 1;
            if (next[lastIndex]?.role !== "model") return prev;

            next[lastIndex] = {
              ...next[lastIndex],
              content: streamedText,
            };

            return next;
          });
        }
      } else {
        const { NvidiaService } = await import("@/lib/nvidia");
        const nvidia = new NvidiaService(apiKey, selectedModel, brewMode);

        const turnPlan = prepareCopilotTurn(
          currentText,
          messages,
          {
            getRecipes: () => recipes,
            getInventory: () => inventory,
            getSettings: () => readSettings(),
          },
          { hasImage: Boolean(currentImage), currentUserMessage: userMessage },
        );

        streamResult = await nvidia.chatStream(
          turnPlan.messagesForModel,
          turnPlan.context,
          nextAbortController.signal,
        );

        setActualModelUsed(streamResult.modelUsed);
        setFallbackOccurred(streamResult.isFallback);

        if (!streamResult || !streamResult.stream) {
          throw new Error("Resposta de streaming indisponível.");
        }

        for await (const chunk of streamResult.stream) {
          const chunkText = chunk.text;
          if (!chunkText) continue;

          streamedText += chunkText;

          setMessages((prev) => {
            const next = [...prev];
            const lastIndex = next.length - 1;
            if (next[lastIndex]?.role !== "model") return prev;

            next[lastIndex] = {
              ...next[lastIndex],
              content: streamedText,
            };

            return next;
          });
        }
      }

      const finalText = streamedText.trim();
      if (!finalText) {
        console.error("[AiAssistant] Resposta vazia da IA", {
          provider: aiProvider,
          model: selectedModel,
          streamedLength: streamedText.length,
        });
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          const cleaned = (last?.role === "model" && !last.content.trim()) ? prev.slice(0, -1) : prev;
          queueMicrotask(() => persistChatHistory(cleaned, currentChatId));
          return cleaned;
        });
        toast({
          title: "A IA não retornou resposta",
          description: "Verifique o modelo selecionado ou tente novamente. Se o problema persistir, confira a chave da API e o provedor ativo.",
          variant: "destructive",
        });
      } else {
        const action = extractJsonObject(finalText);
        if (action && typeof action.action === "string") {
          const act = String(action.action).toUpperCase();
          if (act === "CALCULATE" || act === "RUN_CALCULATOR") {
            const actionPayload = (action.payload && typeof action.payload === "object" ? action.payload : {}) as Record<string, unknown>;
            const calcId = String(actionPayload.calculatorId ?? actionPayload.id ?? action.calculatorId ?? "");
            const values = (actionPayload.values ?? action.values ?? {}) as Record<string, string>;
            const res = executeCalculator(calcId, values);
            const actionMsg = typeof action.message === "string" ? action.message : "";
            const msg = res.ok
              ? `${actionMsg || "Cálculo executado pelo BrewCraft."}\n\n**${res.calculator} (função real):**\n` + res.results.map(r => `- ${r.label}: ${fmt(r.value, r.digits ?? 2)} ${r.unit || ""}`).join("\n")
              : `${actionMsg || "Falha ao executar cálculo."}\n\nErro: ${(res as { error: string }).error}`;
            const updated = [...messages, userMessage, { role: "model" as const, content: msg }];
            setMessages(updated);
            persistChatHistory(updated, currentChatId);
          } else if (!shouldAllowCopilotMutation(currentText, messages, act)) {
            const plainMessage =
              typeof action.message === "string" && action.message.trim()
                ? action.message.trim()
                : finalText.replace(/```(?:json)?[\s\S]*?```/gi, "").trim() ||
                  "Posso ajudar com dúvidas ou análises. Se quiser que eu crie ou altere uma receita no aplicativo, peça explicitamente (ex.: \"crie uma receita de IPA de 20L\").";
            const updated = [...messages, userMessage, { role: "model" as const, content: plainMessage }];
            setMessages(updated);
            persistChatHistory(updated, currentChatId);
          } else {
            const result = handleAiActionObject(action);
            const updated = [...messages, userMessage, { role: "model" as const, content: result.displayMessage }];
            setMessages(updated);
            persistChatHistory(updated, currentChatId);
          }
        } else {
          const updated = [...messages, userMessage, { role: "model" as const, content: streamedText }];
          setMessages(updated);
          persistChatHistory(updated, currentChatId);
        }
      }
    } catch (error: unknown) {
      const rawMessage = error instanceof Error ? error.message : "Não foi possível obter resposta da IA";
      const name = error instanceof Error ? error.name : "Error";

      const isOverloaded =
        /503|UNAVAILABLE|high demand|overloaded|servidor indisponível/i.test(rawMessage);

      console.error("[AiAssistant] Falha no envio da IA", { name, rawMessage, error });

      if (isOverloaded) {
        toast({
          title: "Modelo temporariamente sobrecarregado (503)",
          description: "Tente outro modelo ou aguarde alguns segundos.",
          variant: "destructive",
        });
        // Remove a balão vazia presa após falha
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          const cleaned = (last?.role === "model" && !last.content.trim()) ? prev.slice(0, -1) : prev;
          queueMicrotask(() => persistChatHistory(cleaned, currentChatId));
          return cleaned;
        });
        return;
      }

      if (name === "AbortError" || rawMessage.includes("aborted")) {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last?.role === "model" && !last.content.trim()) return prev.slice(0, -1);
          return prev;
        });
        return;
      }

      // Remove a balão vazia presa após falha
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        const cleaned = (last?.role === "model" && !last.content.trim()) ? prev.slice(0, -1) : prev;
        queueMicrotask(() => persistChatHistory(cleaned, currentChatId));
        return cleaned;
      });

      toast({
        title: "Erro ao enviar para a IA",
        description: rawMessage || "Não foi possível obter resposta da IA. Verifique o modelo selecionado ou tente novamente.",
        variant: "destructive",
      });
    } finally {
      if (abortControllerRef.current === nextAbortController) {
        abortControllerRef.current = null;
      }
      sendLockRef.current = false;
      setIsLoading(false);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (aiProvider === "nvidia") {
      toast({
        title: "Imagem não suportada",
        description: "Os modelos NVIDIA NIM não aceitam entrada de imagens.",
        variant: "default",
      });
      return;
    }
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setSelectedImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const clearConversation = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setMessages([]);
    setSelectedImage(null);
    setRetryMessage(null);
    setPendingProposal(null);
    setProposalError(null);
    if (activeChatId) {
      setHistory((prev) => {
        const nextHistory = prev.filter((session) => session.id !== activeChatId);
        writeStoredAiChats(nextHistory);
        return nextHistory;
      });
    }
    setActiveChatId(null);
  };

  const deleteChatSession = (chatId: string) => {
    setHistory((prev) => {
      const nextHistory = prev.filter((session) => session.id !== chatId);
      writeStoredAiChats(nextHistory);
      return nextHistory;
    });

    if (activeChatId === chatId) {
      setMessages([]);
      setActiveChatId(null);
    }
  };

  const loadChatSession = (chat: ChatSession) => {
    setMessages(chat.messages);
    setActiveChatId(chat.id);
    setRetryMessage(null);
    setPendingProposal(null);
    setProposalError(null);
    setIsHistoryOpen(false);
  };

  const normalizeAiRecipe = (recipeLike: Record<string, unknown> | undefined) => {
    const payload = recipeLike ?? {};
    const equipmentSource = (payload.equipment ?? {}) as Record<string, unknown>;
    const defaultFermentable = { id: uid(), name: "Pale Ale", kg: 4, potential: 1.037, color: 3, type: "grao", price: 0 };
    const defaultHop = { id: uid(), name: "Cascade", grams: 25, alpha: 5.5, minutes: 60, use: "fervura" as const, price: 0 };
    const defaultYeast = { id: uid(), name: "SafAle US-05", attenuation: 81, packs: 1, price: 0 };

    const equipment = {
      ...(defaultEquipment),
      ...((payload.equipment ?? {}) as Partial<Recipe["equipment"]>),
      batchL: Number(equipmentSource.batchL ?? payload.batchSize ?? defaultEquipment.batchL) || defaultEquipment.batchL,
      boilMinutes: Number(equipmentSource.boilMinutes ?? payload.boilTime ?? defaultEquipment.boilMinutes) || defaultEquipment.boilMinutes,
      efficiency: Number(equipmentSource.efficiency ?? payload.efficiency ?? defaultEquipment.efficiency) || defaultEquipment.efficiency,
    };

    const normalizeUse = (value: unknown): HopUse => {
      const raw = String(value ?? "fervura").trim().toLowerCase();
      if (raw.includes("dry") || raw.includes("dryhop") || raw.includes("dry-hop")) return "dryhop";
      if (raw.includes("whirl") || raw.includes("whirlpool")) return "whirlpool";
      if (raw.includes("mosto") || raw.includes("first wort") || raw.includes("first_wort")) return "primeiro_mosto";
      return "fervura";
    };

    const fermentables = Array.isArray(payload.fermentables) && payload.fermentables.length > 0
      ? payload.fermentables.map((item: Record<string, unknown>, index: number) => ({
          id: String(item.id ?? `${uid()}-${index}`),
          name: String(item.name ?? defaultFermentable.name),
          kg: Number(item.kg ?? item.amount ?? 0),
          potential: Number(item.potential ?? item.yield ?? 80) > 0
            ? (Number(item.potential ?? item.yield ?? 80) < 2 ? Number(item.potential ?? item.yield) : 1 + (((Number(item.potential ?? item.yield ?? 80) / 100) * 0.046)))
            : defaultFermentable.potential,
          color: Number(item.color ?? 0),
          type: String(item.type ?? "grao"),
          price: Number(item.price ?? 0),
        }))
      : [defaultFermentable];

    const hops = Array.isArray(payload.hops) && payload.hops.length > 0
      ? payload.hops.map((item: Record<string, unknown>, index: number) => ({
          id: String(item.id ?? `${uid()}-${index}`),
          name: String(item.name ?? defaultHop.name),
          grams: Number(item.grams ?? item.amount ?? 0),
          alpha: Number(item.alpha ?? 5),
          minutes: Number(item.minutes ?? item.time ?? 60),
          use: normalizeUse(item.use),
          price: Number(item.price ?? 0),
        }))
      : [defaultHop];

    const yeasts = Array.isArray(payload.yeasts) && payload.yeasts.length > 0
      ? payload.yeasts.map((item: Record<string, unknown>, index: number) => ({
          id: String(item.id ?? `${uid()}-${index}`),
          name: String(item.name ?? defaultYeast.name),
          attenuation: Number(item.attenuation ?? 75),
          packs: Number(item.packs ?? 1),
          price: Number(item.price ?? 0),
        }))
      : [defaultYeast];

    const finalRecipe: Recipe = {
      id: String(payload.id ?? uid()),
      name: String(payload.name ?? "Nova Receita IA").trim() || "Nova Receita IA",
      styleCode: String(payload.styleCode ?? payload.style ?? "Sem Estilo").trim(),
      author: String(payload.author ?? "IA Assistant"),
      notes: String(payload.notes ?? ""),
      equipment,
      mashSteps: Array.isArray(payload.mashSteps) ? payload.mashSteps.map((step: Record<string, unknown>, index: number) => ({
        name: String(step.name ?? `Etapa ${index + 1}`),
        tempC: Number(step.tempC ?? 66),
        minutes: Number(step.minutes ?? 60),
      })) : [{ name: "Sacarificação", tempC: 66, minutes: 60 }],
      fermentationTempC: Number(payload.fermentationTempC ?? 19),
      fermentationDays: Number(payload.fermentationDays ?? 14),
      fermentables,
      hops,
      yeasts,
      miscs: Array.isArray(payload.miscs) ? payload.miscs.map((item: Record<string, unknown>, index: number) => ({
        id: String(item.id ?? `${uid()}-${index}`),
        name: String(item.name ?? "Adjunto"),
        amount: Number(item.amount ?? 0),
        unit: String(item.unit ?? "un"),
        use: String(item.use ?? "Fervura"),
        price: Number(item.price ?? 0),
      })) : [],
      createdAt: String(payload.createdAt ?? new Date().toISOString()),
      updatedAt: new Date().toISOString(),
    };

    const computedStats = recipeStats(finalRecipe);
    return {
      ...finalRecipe,
      og: computedStats.og,
      fg: computedStats.fg,
      abv: computedStats.abv,
      ibu: computedStats.ibu,
      srm: computedStats.srm,
    } as Recipe & { og: number; fg: number; abv: number; ibu: number; srm: number };
  };

  const handleAiActionObject = (action: unknown): { displayMessage: string } => {
    try {
      const a = (action && typeof action === "object" ? action : {}) as Record<string, unknown>;
      const kind = String(a.action ?? "").toUpperCase();
      const payload = (a.payload && typeof a.payload === "object") ? a.payload as Record<string, unknown> : {};
      const baseMsg = typeof a.message === "string" ? a.message : "Proposta gerada pela IA.";
      const settings = readSettings();

      if (kind === "PROPOSE_CREATE_RECIPE" || kind === "CREATE_RECIPE") {
        const p = proposeRecipeCreate(payload.recipe && typeof payload.recipe === "object" ? payload.recipe as Record<string, unknown> : payload, { settings, inventory });
        if (!p.ok) { const err = p as { error: string; missingInfo?: string[] }; setPendingProposal(null); setProposalError(err.error); return { displayMessage: `${baseMsg}\n\n⚠️ Não foi possível preparar a proposta: ${err.error}${err.missingInfo?.length ? `\nFaltam: ${err.missingInfo.join(", ")}.` : ""}\nResponda com as informações necessárias para eu montar a proposta.` }; }
        setPendingProposal(p.proposal); setProposalError(null);
        return { displayMessage: `${baseMsg}\n\n📋 Proposta pronta para confirmação (nenhuma alteração aplicada ainda). Revise antes/depois e aprove ou rejeite abaixo.` };
      }
      if (kind === "PROPOSE_UPDATE_RECIPE" || kind === "UPDATE_RECIPE") {
        const p = proposeRecipeUpdate(payload.recipe && typeof payload.recipe === "object" ? payload.recipe as Record<string, unknown> : payload, recipes, { settings, inventory });
        if (!p.ok) { const err = p as { error: string; missingInfo?: string[] }; setPendingProposal(null); setProposalError(err.error); return { displayMessage: `${baseMsg}\n\n⚠️ Não foi possível preparar a alteração: ${err.error}${err.missingInfo?.length ? `\nFaltam: ${err.missingInfo.join(", ")}.` : ""}` }; }
        setPendingProposal(p.proposal); setProposalError(null);
        return { displayMessage: `${baseMsg}\n\n📋 Alteração proposta (não aplicada). Revise antes/depois e confirme para aplicar.` };
      }
      if (kind === "PROPOSE_ADD_INVENTORY" || kind === "ADD_INVENTORY") {
        const p = proposeInventoryAdd(payload, inventory);
        if (!p.ok) { const err = p as { error: string; missingInfo?: string[] }; setPendingProposal(null); setProposalError(err.error); return { displayMessage: `${baseMsg}\n\n⚠️ Não foi possível preparar a alteração de inventário: ${err.error}${err.missingInfo?.length ? `\nFaltam: ${err.missingInfo.join(", ")}.` : ""}` }; }
        setPendingProposal(p.proposal); setProposalError(null);
        return { displayMessage: `${baseMsg}\n\n📋 Alteração de inventário proposta (não aplicada). Confirme para aplicar.` };
      }
      if (kind === "UPDATE_SETTING") {
        try { saveSettings(payload as Record<string, unknown>); return { displayMessage: baseMsg || "Configurações atualizadas." }; }
        catch (e) { return { displayMessage: `Falha ao atualizar configurações: ${e instanceof Error ? e.message : "erro desconhecido"}` }; }
      }
      const proposeDispatch: Record<string, (payload: Record<string, unknown>) => { ok: true; proposal: Proposal } | { ok: false; error: string; missingInfo?: string[] }> = {
        "PROPOSE_DUPLICATE_RECIPE": (payload) => proposeDuplicateRecipe(payload, recipes, { settings }),
        "DUPLICATE_RECIPE": (payload) => proposeDuplicateRecipe(payload, recipes, { settings }),
        "PROPOSE_DELETE_RECIPE": (payload) => proposeDeleteRecipe(payload, recipes),
        "DELETE_RECIPE": (payload) => proposeDeleteRecipe(payload, recipes),
        "PROPOSE_SCALE_RECIPE": (payload) => proposeScaleRecipe(payload, recipes),
        "SCALE_RECIPE": (payload) => proposeScaleRecipe(payload, recipes),
        "PROPOSE_CREATE_BATCH": (payload) => proposeCreateBatch(payload, { recipes, batches: read("batches") }),
        "CREATE_BATCH": (payload) => proposeCreateBatch(payload, { recipes, batches: read("batches") }),
        "PROPOSE_UPDATE_BATCH": (payload) => proposeUpdateBatch(payload, read("batches")),
        "UPDATE_BATCH": (payload) => proposeUpdateBatch(payload, read("batches")),
        "PROPOSE_COMPLETE_BATCH": (payload) => proposeCompleteBatch(payload, read("batches")),
        "COMPLETE_BATCH": (payload) => proposeCompleteBatch(payload, read("batches")),
        "PROPOSE_DELETE_BATCH": (payload) => proposeDeleteBatch(payload, read("batches")),
        "DELETE_BATCH": (payload) => proposeDeleteBatch(payload, read("batches")),
        "PROPOSE_UPDATE_INVENTORY": (payload) => proposeUpdateInventory(payload, inventory),
        "UPDATE_INVENTORY": (payload) => proposeUpdateInventory(payload, inventory),
        "PROPOSE_DEDUCT_INVENTORY": (payload) => proposeDeductInventory(payload, inventory),
        "DEDUCT_INVENTORY": (payload) => proposeDeductInventory(payload, inventory),
        "PROPOSE_DELETE_INVENTORY": (payload) => proposeDeleteInventory(payload, inventory),
        "DELETE_INVENTORY": (payload) => proposeDeleteInventory(payload, inventory),
        "PROPOSE_CREATE_PROFILE": (payload) => proposeCreateProfile(payload),
        "CREATE_PROFILE": (payload) => proposeCreateProfile(payload),
        "PROPOSE_UPDATE_PROFILE": (payload) => proposeUpdateProfile(payload),
        "UPDATE_PROFILE": (payload) => proposeUpdateProfile(payload),
        "PROPOSE_DELETE_PROFILE": (payload) => proposeDeleteProfile(payload),
        "DELETE_PROFILE": (payload) => proposeDeleteProfile(payload),
        "PROPOSE_CREATE_TIMER": (payload) => proposeTimerAction(payload),
        "CREATE_TIMER": (payload) => proposeTimerAction(payload),
        "PROPOSE_START_TIMER": (payload) => proposeTimerAction(payload),
        "START_TIMER": (payload) => proposeTimerAction(payload),
        "PROPOSE_PAUSE_TIMER": (payload) => proposeTimerAction(payload),
        "PAUSE_TIMER": (payload) => proposeTimerAction(payload),
        "PROPOSE_RESUME_TIMER": (payload) => proposeTimerAction(payload),
        "RESUME_TIMER": (payload) => proposeTimerAction(payload),
        "PROPOSE_RESET_TIMER": (payload) => proposeTimerAction(payload),
        "RESET_TIMER": (payload) => proposeTimerAction(payload),
        "PROPOSE_DELETE_TIMER": (payload) => proposeTimerAction(payload),
        "DELETE_TIMER": (payload) => proposeTimerAction(payload),
        "PROPOSE_NAVIGATE": (payload) => proposeNavigate(payload),
        "NAVIGATE": (payload) => proposeNavigate(payload),
      };
      if (kind === "PROPOSE_NAVIGATE" || kind === "NAVIGATE") {
        const nav = proposeNavigate(payload);
        if (nav.ok === false) { setProposalError(nav.error); return { displayMessage: `⚠️ ${nav.error}` }; }
        navigate(nav.proposal.path);
        return { displayMessage: `Navegando para ${nav.proposal.path}.` };
      }
      const newFn = proposeDispatch[kind];
      if (newFn) {
        const p = newFn(payload);
        if (!p.ok) { const err = p as { error: string; missingInfo?: string[] }; setPendingProposal(null); setProposalError(err.error); return { displayMessage: `${baseMsg}\n\n⚠️ Não foi possível preparar a ação: ${err.error}${err.missingInfo?.length ? `\nFaltam: ${err.missingInfo.join(", ")}.` : ""}` }; }
        setPendingProposal(p.proposal); setProposalError(null);
        const destructive = (p.proposal as { destructive?: boolean }).destructive === true;
        return { displayMessage: `${baseMsg}\n\n📋 Proposta pronta para confirmação (nenhuma alteração aplicada ainda).${destructive ? "\n⚠️ Ação destrutiva — confirme explicitamente." : ""}` };
      }
      return { displayMessage: baseMsg };
    } catch (e) {
      const err = e instanceof Error ? e.message : "erro ao processar ação";
      setProposalError(err);
      return { displayMessage: `Não foi possível processar a ação da IA: ${err}` };
    }
  };

  const approveProposal = () => {
    if (!pendingProposal) return;
    const latestRecipes = read("recipes");
    const latestInventory = read("inventory");
    const latestBatches = read("batches");
    const latestTimers = readTimers();
    const latestProfiles: Record<string, SavedProfile[]> = {};
    for (const slug of ["equipamento", "mostura", "fermentacao", "agua", "estilos"] as const) {
      const list = readProfiles(slug);
      if (list.length > 0) latestProfiles[slug] = list;
    }
    const result = applyProposal(pendingProposal, { recipes: latestRecipes, inventory: latestInventory, batches: latestBatches, profiles: latestProfiles, timers: latestTimers });
    if (!result.ok) {
      const err = result as { error: string };
      toast({ title: "Operação não aplicada", description: err.error, variant: "destructive" });
      const msg: Message = { role: "model", content: `❌ Alteração não aplicada: ${err.error}` };
      const next = [...messages, msg]; setMessages(next); persistChatHistory(next, activeChatId ?? undefined);
      setPendingProposal(null);
      setProposalError(err.error);
      return;
    }
    if (result.recipes) setRecipes(result.recipes);
    if (result.inventory) setInventory(result.inventory);
    if (result.batches) write("batches", result.batches);
    if (result.profiles) {
      for (const [slug, list] of Object.entries(result.profiles)) {
        if (slug === "equipamento" || slug === "mostura" || slug === "fermentacao" || slug === "agua" || slug === "estilos") {
          writeProfiles(slug, list);
        }
      }
    }
    if (result.timers) saveTimers(result.timers);
    const msg: Message = { role: "model", content: `✅ ${result.message} (aplicado após sua confirmação).` };
    const next = [...messages, msg]; setMessages(next); persistChatHistory(next, activeChatId ?? undefined);
    toast({ title: "Alteração aplicada", description: result.message });
    setPendingProposal(null); setProposalError(null);
  };

  const rejectProposal = useCallback(() => {
    if (!pendingProposal) return;
    const msg: Message = { role: "model", content: "Proposta rejeitada. Nenhuma alteração foi aplicada." };
    const next = [...messages, msg];
    setMessages(next);
    persistChatHistory(next, activeChatId ?? undefined);
    setPendingProposal(null);
    setProposalError(null);
  }, [pendingProposal, messages, activeChatId, persistChatHistory]);

  const isKeyModalOpen = (aiProvider === "gemini" || NVIDIA_PROXY_AVAILABLE) && (showKeyTutorial || (!apiKey && !keyModalDismissed));

  // Escape key to dismiss proposals and API key card
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (pendingProposal) {
          rejectProposal();
        } else if (proposalError) {
          setProposalError(null);
        } else if (isKeyModalOpen) {
          setShowKeyTutorial(false);
          setKeyModalDismissed(true);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pendingProposal, proposalError, isKeyModalOpen, rejectProposal]);

  const applyAiAction = (content: string) => {
    const obj = extractJsonObject(content);
    if (!obj) return false;
    handleAiActionObject(obj);
    return true;
  };

  return (
    <div className="flex flex-col h-[calc(100vh-120px)] max-w-4xl mx-auto">
      <style>{`
        @keyframes slide-in {
          from { opacity: 0; transform: translateY(-4px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes slide-up {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes slide-down {
          from { opacity: 0; transform: translateY(-8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .animate-slide-in { animation: slide-in 0.4s cubic-bezier(0.16, 1, 0.3, 1); }
        .animate-slide-up { animation: slide-up 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
        .animate-slide-down { animation: slide-down 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
        .animate-fade-in { animation: fade-in 0.3s ease-out; }
      `}</style>

      <div className="mb-4 flex flex-col gap-3">
        {/* Linha 1: Logo + "Assistente IA" + Ei BrewCraft à direita */}
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src={geminiLogo}
              alt="Assistente IA"
              className="h-14 w-16 object-contain shrink-0"
            />
            <h1 className="text-xl font-bold text-foreground leading-none">
              Assistente IA
            </h1>
          </div>

          <div
            className="flex items-center gap-2 shrink-0 border-l border-border pl-4"
            title="Ativar/desativar escuta por voz (Ei BrewCraft)"
          >
            <Mic className="w-4 h-4 shrink-0 text-muted-foreground" />
            <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
              Ei BrewCraft
            </span>
            <Switch
              checked={wakeWord.enabled}
              onCheckedChange={() => wakeWord.toggleEnabled()}
              aria-label="Ativar/desativar escuta por voz (Ei BrewCraft)"
            />
          </div>
          <SectionInfoButton sectionId="ai" />
        </div>

        {/* Linha 2: Seletor de provedor (Gemini / NVIDIA) alinhado à esquerda, logo acima do modelo */}
        <div className="flex items-center gap-2 min-w-0">
          <Select
            value={aiProvider}
            onValueChange={(v) => {
              setKeyModalDismissed(false);
              saveSettingsHook({ aiProvider: v as "gemini" | "nvidia" });
            }}
          >
            <SelectTrigger className="h-9 w-[220px] sm:w-[240px] rounded-lg border-primary/30 bg-background/90 px-3 text-sm font-medium shadow-sm hover:border-primary/60 transition-colors">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start" className="max-h-72">
              <SelectItem value="gemini" className="py-2.5">
                <span className="flex items-center gap-2.5">
                  <GeminiProviderIcon className="w-5 h-5 shrink-0" />
                  <span>Gemini (Google)</span>
                </span>
              </SelectItem>
              <SelectItem value="nvidia" disabled={!NVIDIA_PROXY_AVAILABLE} className="py-2.5">
                <span className="flex items-center gap-2.5">
                  <NvidiaProviderIcon className="w-5 h-5 shrink-0" />
                  <span>NVIDIA NIM{!NVIDIA_PROXY_AVAILABLE ? " (backend não configurado)" : ""}</span>
                </span>
              </SelectItem>
            </SelectContent>
          </Select>
          {fallbackOccurred && (
            <Badge variant="outline" className="text-[10px] py-0 h-5 border-amber-500 text-amber-600 bg-amber-50">
              Fallback Ativo
            </Badge>
          )}
        </div>

        {/* Linha 3: Barra de ferramentas (modelo, botões e histórico) com folga acima do chat */}
        <div className="flex w-full flex-row flex-wrap items-center gap-2">
          {(aiProvider === "gemini" || NVIDIA_PROXY_AVAILABLE) && (
            <>
              <ModelSelector
                model={selectedModel}
                onChange={(m) => saveSettingsHook(aiProvider === "gemini" ? { geminiModel: m } : { nvidiaModel: m })}
                provider={aiProvider}
                options={modelOptions}
              />
              <Button
                variant="outline"
                size="sm"
                className="h-9 w-9 shrink-0 transition-colors"
                onClick={() => { void refreshModelCatalog(); }}
                title="Atualizar lista de modelos da API"
                aria-label="Atualizar lista de modelos da API"
                disabled={refreshingModels}
              >
                <RefreshCw className={`w-4 h-4 ${refreshingModels ? "animate-spin" : ""}`} />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-9 w-9 shrink-0 transition-colors"
                onClick={() => { void handleTestModels(); }}
                title="Testar modelos com requisição real"
                aria-label="Testar modelos com requisição real"
                disabled={testingModels}
              >
                <FlaskConical className={`w-4 h-4 ${testingModels ? "animate-spin" : ""}`} />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-9 w-9 shrink-0 transition-colors"
                onClick={() => { void resetModelRegistry(); }}
                title="Resetar cache e status dos modelos"
                aria-label="Resetar cache e status dos modelos"
              >
                <RotateCcw className="w-4 h-4" />
              </Button>
            </>
          )}
          {apiKey && (aiProvider === "gemini" || NVIDIA_PROXY_AVAILABLE) && (
            <KeyManagementButton
              apiKey={apiKey}
              provider={aiProvider}
              onChangeKey={handleChangeKey}
              onTestKey={handleTestKey}
              testing={testingKey}
              showKeySetup={showKeyTutorial}
            />
          )}
          <Button variant="outline" size="sm" className="h-9 whitespace-nowrap shrink-0 transition-colors" onClick={() => setIsHistoryOpen((prev) => !prev)}>
            Histórico
          </Button>
          <Button variant="outline" size="sm" className="h-9 whitespace-nowrap shrink-0 transition-colors" onClick={clearConversation}>
            <Trash2 className="w-4 h-4 shrink-0 mr-2" />
            Limpar
          </Button>
          <Button variant="outline" size="sm" className="h-9 whitespace-nowrap shrink-0 transition-colors" onClick={() => {
            setMessages([]);
            setActiveChatId(null);
            setPendingProposal(null);
            setProposalError(null);
            setRetryMessage(null);
            setSelectedImage(null);
          }}>
            <PlusCircle className="w-4 h-4 shrink-0 mr-2" />
            Nova Conversa
          </Button>
        </div>
      </div>
      {aiProvider === "nvidia" && !NVIDIA_PROXY_AVAILABLE && (
        <div role="status" className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-muted-foreground">
          {NVIDIA_UNAVAILABLE_MESSAGE}
        </div>
      )}
      {isKeyModalOpen && (
        <ApiKeySetupCard
          currentKey={apiKey}
          onSave={handleSaveKey}
          onTest={handleTestKey}
          onClose={() => {
            setShowKeyTutorial(false);
            setKeyModalDismissed(true);
          }}
          testing={testingKey}
          showTutorial={showKeyTutorial}
          onToggleTutorial={() => setShowKeyTutorial(!showKeyTutorial)}
          provider={aiProvider}
        />
      )}

      <div className="flex flex-1 gap-4 min-h-0">
        {isHistoryOpen && (
          <aside className="w-80 shrink-0 rounded-xl border border-slate-700/80 bg-slate-900/90 text-slate-100 shadow-lg backdrop-blur-sm overflow-hidden animate-slide-in">
            <div className="border-b border-slate-700/80 p-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Histórico de chats</h2>
                <span className="text-[10px] text-slate-300">{history.length} chats</span>
              </div>
              <p className="mt-2 text-[11px] text-slate-300">Total: {Number(totalHistorySizeMB).toFixed(3)} MB</p>
            </div>

            <div className="space-y-3 p-3">
              <label className="flex items-center justify-between gap-3 rounded-md border border-slate-700 bg-slate-800/80 px-2 py-2 text-xs text-slate-200">
                <span>Habilitar sincronização em nuvem</span>
                <input
                  type="checkbox"
                  checked={cloudSyncEnabled}
                  onChange={(e) => setCloudSyncEnabled(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
              </label>

              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => {
                  setHistory([]);
                  writeStoredAiChats([]);
                  setMessages([]);
                  setActiveChatId(null);
                }}
              >
                Excluir Todos os Chats
              </Button>
            </div>

            <div className="max-h-[calc(100vh-250px)] overflow-y-auto p-3 pt-0">
              {history.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhum chat salvo ainda.</p>
              ) : (
                <div className="space-y-2">
                  {history.map((session) => (
                    <div
                      key={session.id}
                      className={`rounded-lg border p-2 text-left transition ${activeChatId === session.id ? "border-primary bg-slate-800" : "border-slate-700 bg-slate-800/60"}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => loadChatSession(session)}>
                          <p className="truncate text-sm font-medium text-slate-100">{session.title}</p>
                          <p className="mt-1 text-[10px] text-slate-400">{new Date(session.updatedAt).toLocaleDateString("pt-BR")}</p>
                          <p className="mt-1 text-[10px] text-slate-300">{Number(getSizeMB(session)).toFixed(3)} MB</p>
                        </button>
                        <button
                          type="button"
                          className="rounded p-1 text-slate-400 hover:text-destructive"
                          onClick={() => deleteChatSession(session.id)}
                          aria-label={`Excluir chat ${session.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}

        <Card className="flex-1 overflow-hidden flex flex-col bg-slate-50/50 dark:bg-slate-900/50 min-h-0 relative">
          <div className="flex items-center gap-1 px-4 pt-3 flex-wrap">
            <span className="text-xs text-muted-foreground">Modo cervejeiro:</span>
            {BREW_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setBrewMode(m.id)}
                className={
                  brewMode === m.id
                    ? "rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary"
                    : "rounded-full border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"
                }
                aria-pressed={brewMode === m.id}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="absolute top-4 right-4 flex items-center gap-2 z-10">
            {live.isActive && (
              <Badge variant="outline" className="bg-red-50 text-red-600 border-red-200 animate-pulse flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-red-600" />
                Gemini Live Ativo
                {live.isSpeaking && " (Falando)"}
              </Badge>
            )}
          </div>
           <ScrollArea className="flex flex-col flex-1 min-h-0 p-4" ref={scrollRef}>
             {messages.length === 0 ? (
               <div className="flex flex-col items-center justify-center h-full min-h-full flex-1 text-center gap-4">
                 <img src={geminiLogo} alt="Assistente IA" className="w-20 h-20 object-contain opacity-20" />
                 <div>
                   <p className="text-xl font-medium text-muted-foreground">Como posso ajudar na sua brassagem hoje?</p>
                   <p className="text-sm text-muted-foreground max-w-xs mx-auto">
                     Você pode pedir receitas, tirar dúvidas técnicas ou analisar problemas na sua cerveja.
                   </p>
                 </div>
               </div>
             ) : (
               <div className="space-y-4">
                 <div className="flex justify-center py-2 opacity-70 select-none pointer-events-none" aria-hidden="true">
                   <div className="flex flex-col items-center">
                     <span className="text-xl font-extrabold tracking-tight text-muted-foreground">BrewCraft</span>
                     <span className="text-[10px] uppercase tracking-[0.3em] text-muted-foreground/80">brewing toolkit</span>
                   </div>
                 </div>
                 {messages.map((m, i) => {
                   const action = m.role === "model" ? parseAiAction(m.content) : null;
                   const recipePreview = !action && m.role === "model" ? parseRecipeMarkdown(m.content) : null;
                   const displayContent = action ? action.message : recipePreview?.explanation || m.content;

                   return (
                     <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                       <div className={`flex gap-3 max-w-[85%] ${m.role === "user" ? "flex-row-reverse" : "flex-row"}`}>
                         <div className={`mt-1 p-2 rounded-full h-fit ${m.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
                           {m.role === "user" ? <User className="w-4 h-4" /> : <img src={geminiLogo} alt="Assistente IA" className="w-10 h-10 object-contain" />}
                         </div>
                        <div className="space-y-2">
                          <div className={`p-3 rounded-2xl ${
                            m.role === "user"
                            ? "bg-primary text-primary-foreground rounded-tr-none"
                            : "bg-white dark:bg-slate-800 border rounded-tl-none shadow-sm"
                          }`}>
                            {m.image && (
                              <img src={m.image} alt="Upload" className="max-w-xs rounded-lg mb-2 border" />
                            )}

                            {recipePreview ? (
                              <div className="space-y-3">
                                {recipePreview.explanation && (
                                  <MarkdownContent
                                    content={recipePreview.explanation}
                                    className="text-slate-700 dark:text-slate-200"
                                  />
                                )}
                              </div>
                            ) : m.role === "model" ? (
                              <MarkdownContent content={displayContent} />
                            ) : (
                              <p className="text-sm whitespace-pre-wrap leading-relaxed">{displayContent}</p>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => copyMessage(m.content, i)}
                              aria-label="Copiar mensagem"
                              title="Copiar mensagem"
                            >
                              {copiedIndex === i ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                const preview = m.content.trim().replace(/\s+/g, " ").slice(0, 180);
                                setReplyTo({ index: i, role: m.role, preview });
                                textareaRef.current?.focus();
                              }}
                              aria-label="Responder a esta mensagem"
                              title="Responder"
                            >
                              <Reply className="w-4 h-4" />
                            </Button>
                          </div>

                          {m.role === "model" && m.content.includes("A IA respondeu sem conteúdo") && (
                            <div className="rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/20 p-3 text-sm text-amber-900 dark:text-amber-100">
                              <p className="font-medium">Resposta vazia da IA</p>
                              <p className="mt-1">A IA não retornou conteúdo útil. Você pode tentar novamente.</p>
                              <Button
                                variant="secondary"
                                size="sm"
                                className="mt-3 w-full gap-2"
                                type="button"
                                onClick={retryLastRequest}
                              >
                                <Send className="w-4 h-4" />
                                Tentar novamente
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {showSecondOpinion && messages.length > 0 && messages[messages.length - 1]?.role === "model" && (messages[messages.length - 1] as Message).content.trim() !== "" && (
                  <div className="flex justify-start">
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      type="button"
                      disabled={isLoadingSecondOpinion}
                      aria-busy={isLoadingSecondOpinion}
                      onClick={() => { void handleSecondOpinion(); }}
                    >
                      {isLoadingSecondOpinion ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          {aiProvider === "nvidia" ? "Pedindo 2ª opinião (Gemini)..." : "Pedindo 2ª opinião (NVIDIA)..."}
                        </>
                      ) : (
                        aiProvider === "nvidia" ? "Pedir 2ª opinião (Gemini)" : "Pedir 2ª opinião (NVIDIA)"
                      )}
                    </Button>
                  </div>
                )}
                 {isLoading && !(messages.length > 0 && messages[messages.length - 1]?.role === "model" && (messages[messages.length - 1] as Message).content === "") && (
                   <div className="flex justify-start">
                     <div className="flex gap-3 max-w-[85%]">
                       <div className="mt-1 p-2 rounded-full bg-muted h-fit">
                         <img src={geminiLogo} alt="Assistente IA" className="w-10 h-10 object-contain" />
                       </div>
                       <div className="bg-white dark:bg-slate-800 border rounded-2xl rounded-tl-none p-4 shadow-sm">
                         <Loader2 className="w-5 h-5 animate-spin text-primary" />
                      </div>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
            )}
          </ScrollArea>

          {(pendingProposal || proposalError) && (
            <div className="shrink-0 max-h-[55%] flex flex-col border-t bg-amber-50/90 dark:bg-amber-950/30 animate-slide-in">
              <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-amber-200/60 dark:border-amber-800/50">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-sm">
                    {pendingProposal
                      ? "Confirmação necessária (nenhuma alteração aplicada automaticamente)"
                      : "Não foi possível preparar a ação"}
                  </p>
                  {pendingProposal && (
                    <Badge variant="outline">
                      {({ CREATE_RECIPE: "Criar receita", UPDATE_RECIPE: "Editar receita", ADD_INVENTORY: "Alterar inventário", DUPLICATE_RECIPE: "Duplicar receita", DELETE_RECIPE: "Excluir receita", SCALE_RECIPE: "Escalar receita", CREATE_BATCH: "Criar lote", UPDATE_BATCH: "Editar lote", COMPLETE_BATCH: "Concluir lote", DELETE_BATCH: "Excluir lote", UPDATE_INVENTORY: "Editar inventário", DEDUCT_INVENTORY: "Dar baixa no inventário", DELETE_INVENTORY: "Excluir item do inventário", CREATE_PROFILE: "Criar perfil", UPDATE_PROFILE: "Editar perfil", DELETE_PROFILE: "Excluir perfil", CREATE_TIMER: "Criar timer", START_TIMER: "Iniciar timer", PAUSE_TIMER: "Pausar timer", RESUME_TIMER: "Retomar timer", RESET_TIMER: "Resetar timer", DELETE_TIMER: "Excluir timer", NAVIGATE: "Navegar" } as Record<string, string>)[pendingProposal.kind] ?? pendingProposal.kind}
                    </Badge>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  onClick={() => {
                    if (pendingProposal) {
                      rejectProposal();
                    } else {
                      setProposalError(null);
                    }
                  }}
                  aria-label="Fechar painel de confirmação"
                >
                  <XCircle className="w-4 h-4" />
                </Button>
              </div>
              <div className="overflow-y-auto min-h-0 p-4 space-y-3 text-sm">
                {proposalError && <p className="text-sm text-destructive">{proposalError}</p>}
                {pendingProposal && (
                  <>
                    {(() => {
                      const p = pendingProposal;
                      // Type guard for proposals with affectedIngredients (top-level array)
                      const hasAffectedIngredients = (
                        proposal: typeof pendingProposal
                      ): proposal is
                        | import("@/lib/ai-copilot").RecipeProposal
                        | import("@/lib/ai-copilot").InventoryProposal => {
                        return (
                          proposal.kind === "CREATE_RECIPE" ||
                          proposal.kind === "UPDATE_RECIPE" ||
                          proposal.kind === "ADD_INVENTORY"
                        );
                      };

                      // Type guard for proposals with top-level before/after
                      const hasBeforeAfter = (
                        proposal: typeof pendingProposal
                      ): proposal is
                        | import("@/lib/ai-copilot").RecipeProposal
                        | import("@/lib/ai-copilot").InventoryProposal => {
                        return (
                          proposal.kind === "CREATE_RECIPE" ||
                          proposal.kind === "UPDATE_RECIPE" ||
                          proposal.kind === "ADD_INVENTORY"
                        );
                      };

                      // Type guard for proposals with warnings
                      const hasWarnings = (
                        proposal: typeof pendingProposal
                      ): proposal is
                        | import("@/lib/ai-copilot").RecipeProposal
                        | import("@/lib/ai-copilot").InventoryProposal => {
                        return (
                          proposal.kind === "CREATE_RECIPE" ||
                          proposal.kind === "UPDATE_RECIPE" ||
                          proposal.kind === "ADD_INVENTORY"
                        );
                      };

                      // Type guard for RecipeProposal specifically
                      const isRecipeProposal = (
                        proposal: typeof pendingProposal
                      ): proposal is import("@/lib/ai-copilot").RecipeProposal => {
                        return (
                          proposal.kind === "CREATE_RECIPE" ||
                          proposal.kind === "UPDATE_RECIPE"
                        );
                      };

                      return (
                        <>
                          {hasAffectedIngredients(p) && (
                            <div>
                              <p className="font-medium">Ingredientes/itens afetados</p>
                              <p className="text-muted-foreground">
                                {p.affectedIngredients.length
                                  ? p.affectedIngredients.join(", ")
                                  : "—"}
                              </p>
                            </div>
                          )}
                          {hasBeforeAfter(p) && p.kind !== "ADD_INVENTORY" && (() => {
                            const rows: [string, string, string][] = [
                              ["Receita", p.before?.name || "—", p.after.name],
                              ["OG", p.before ? fmt(p.before.results.og, 3) : "—", fmt(p.after.results.og, 3)],
                              ["FG", p.before ? fmt(p.before.results.fg, 3) : "—", fmt(p.after.results.fg, 3)],
                              ["ABV", p.before ? `${fmt(p.before.results.abv)}%` : "—", `${fmt(p.after.results.abv)}%`],
                              ["IBU", p.before ? fmt(p.before.results.ibu, 1) : "—", fmt(p.after.results.ibu, 1)],
                              ["EBC/SRM", p.before ? `${fmt(p.before.results.ebc, 1)} / ${fmt(p.before.results.srm, 1)}` : "—", `${fmt(p.after.results.ebc, 1)} / ${fmt(p.after.results.srm, 1)}`],
                              ["Volume (L)", p.before ? String(p.before.batchSizeL) : "—", String(p.after.batchSizeL)],
                              ["Eficiência", p.before ? `${p.before.efficiency}%` : "—", `${p.after.efficiency}%`],
                            ];
                            return (
                              <>
                                <div className="overflow-x-auto">
                                  <table className="w-full text-xs border border-border rounded-md">
                                    <thead className="bg-muted/50">
                                      <tr>
                                        <th className="text-left p-2">Métrica</th>
                                        <th className="text-left p-2">Antes</th>
                                        <th className="text-left p-2">Depois</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {rows.map(([k, a, b]) => (
                                        <tr key={k} className="border-t border-border">
                                          <td className="p-2 font-medium">{k}</td>
                                          <td className="p-2">{a}</td>
                                          <td className="p-2">{b}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                {isRecipeProposal(p) && (
                                  <div className="text-xs text-muted-foreground space-y-1">
                                    <p>
                                      <b>Fermentáveis:</b>{" "}
                                      {p.after.fermentables.map((f) => `${f.kg} kg ${f.name}`).join("; ") || "—"}
                                    </p>
                                    <p>
                                      <b>Lúpulos:</b>{" "}
                                      {p.after.hops
                                        .map((h) => `${h.grams} g ${h.name} (${h.use}${h.minutes ? ` ${h.minutes}min` : ""})`)
                                        .join("; ") || "—"}
                                    </p>
                                    <p>
                                      <b>Leveduras:</b>{" "}
                                      {p.after.yeasts.map((y) => `${y.packs}x ${y.name}`).join("; ") || "—"}
                                    </p>
                                    {p.after.miscs?.length ? (
                                      <p>
                                        <b>Outros:</b>{" "}
                                        {p.after.miscs.map((m) => `${m.amount} ${m.unit} ${m.name}`).join("; ")}
                                      </p>
                                    ) : null}
                                  </div>
                                )}
                                {isRecipeProposal(p) && p.inventoryCheck?.some((x) => x.missing > 0) && (
                                  <div className="text-xs text-amber-700 dark:text-amber-300">
                                    <b>Faltas no estoque (respeitando quantidades disponíveis):</b>{" "}
                                    {p.inventoryCheck
                                      .filter((x) => x.missing > 0)
                                      .map((x) => `${x.name}: faltam ${fmt(x.missing, 2)} ${x.unit}`)
                                      .join("; ")}
                                  </div>
                                )}
                              </>
                            );
                          })(                          )}
                          {hasBeforeAfter(p) && p.kind === "ADD_INVENTORY" && (
                            <div className="text-xs space-y-1">
                              <p>
                                <b>Antes:</b>{" "}
                                {p.before
                                  ? `${p.before.amount} ${p.before.unit} ${p.before.name}`
                                  : "Item novo"}
                              </p>
                              <p>
                                <b>Depois:</b>{" "}
                                {p.after.amount} {p.after.unit} {p.after.name}
                              </p>
                            </div>
                          )}
                          {hasWarnings(p) && p.warnings?.length ? (
                            <div className="text-xs text-amber-700">
                              Avisos: {p.warnings.join("; ")}
                            </div>
                          ) : null}
                        </>
                      );
                    })()}
                  </>
                )}
              </div>
              {pendingProposal && (
                <div className="shrink-0 flex gap-2 flex-wrap px-4 py-3 border-t border-amber-200/60 dark:border-amber-800/50 bg-amber-50/95 dark:bg-amber-950/40">
                  <Button type="button" size="sm" onClick={approveProposal}>Aprovar e aplicar</Button>
                  <Button type="button" size="sm" variant="destructive" onClick={rejectProposal}>Rejeitar</Button>
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleSend} className="shrink-0 p-4 bg-white dark:bg-slate-800 border-t">
            {selectedImage && (
              <div className="relative inline-block mb-2">
                <img src={selectedImage} alt="Preview" className="h-20 w-20 object-cover rounded-md border" />
                <button
                  type="button"
                  onClick={() => setSelectedImage(null)}
                  className="absolute -top-2 -right-2 bg-destructive text-destructive-foreground rounded-full p-1 shadow-lg"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            )}
            {replyTo && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm mb-2">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <span className="text-xs font-semibold text-primary uppercase tracking-wider">
                    Respondendo a {replyTo.role === "user" ? "você" : "Assistente IA"}
                  </span>
                  <p className="text-xs text-muted-foreground truncate">{replyTo.preview}</p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setReplyTo(null)}
                  aria-label="Cancelar resposta"
                  title="Cancelar resposta"
                >
                  <XCircle className="w-4 h-4" />
                </Button>
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="file"
                accept="image/*"
                className="hidden"
                ref={fileInputRef}
                onChange={handleImageUpload}
              />
              <Button
                variant="outline"
                size="icon"
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isLoading || aiProvider === "nvidia"}
                title={aiProvider === "nvidia" ? "NVIDIA não suporta imagens" : undefined}
              >
                <ImageIcon className="w-5 h-5" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                type="button"
                onClick={live.isActive ? live.disconnect : live.connect}
                disabled={isLoading || live.isConnecting}
                className={live.isActive ? "bg-red-50 border-red-200 text-red-600 hover:bg-red-100" : ""}
                aria-label={live.isActive ? "Encerrar conversa Live" : "Iniciar Gemini Live"}
              >
                {live.isConnecting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : live.isActive ? (
                  <MicOff className="w-5 h-5" />
                ) : (
                  <Brain className="w-5 h-5" />
                )}
              </Button>
              <div className="flex flex-col gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  type="button"
                  onClick={toggleRecording}
                  disabled={isLoading || live.isActive}
                  aria-label={isRecording ? "Parar gravação de voz" : "Gravar por voz"}
                >
                  <Mic className={`w-5 h-5 ${isRecording ? "text-red-500 animate-pulse" : ""}`} />
                </Button>
                {live.isActive && (
                  <select
                    value={liveModel}
                    onChange={(e) => setLiveModel(e.target.value)}
                    className="absolute -top-8 left-1/2 -translate-x-1/2 bg-white dark:bg-slate-800 border rounded text-[10px] px-1 shadow-sm"
                  >
                    {GEMINI_3_LIVE_MODELS.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                )}
              </div>
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.currentTarget.style.height = "auto";
                  e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 160)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (!isLoading && (input.trim() || selectedImage || !apiKey)) {
                      void handleSend();
                      if (textareaRef.current) textareaRef.current.style.height = "auto";
                    }
                  }
                }}
                placeholder={
                  apiKey
                    ? "Pergunte sobre sua cerveja... (Enter envia, Shift+Enter quebra linha)"
                    : `Pergunte sobre sua cerveja (pedirá a chave ${aiProvider === "gemini" ? "Gemini" : "NVIDIA"})...`
                }
                disabled={isLoading}
                className="flex-1 min-h-[40px] max-h-[160px] resize-none overflow-y-auto rounded-md border border-input bg-background px-3 py-2 text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button type="submit" disabled={isLoading || (Boolean(apiKey) && !input.trim() && !selectedImage)}>
                <Send className="w-5 h-5" />
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}