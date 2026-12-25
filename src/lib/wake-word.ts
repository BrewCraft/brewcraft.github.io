// Detecção de wake word "Ei BrewCraft" (pt-BR) e utilitários de áudio/voz.

export interface WakeWordMatch {
  matched: boolean;
  command: string;
}

const WAKE_WORD_REGEX = /\b(?:ei|hey|ok|oie)\s+brew[\s-]?craft\b|\b(?:ei)\s+(?:brucraft|breucraft)\b/i;

export function detectWakeWord(transcript: string): WakeWordMatch {
  const text = (transcript ?? "").trim();
  if (!text) return { matched: false, command: "" };
  const m = text.match(WAKE_WORD_REGEX);
  if (!m || m.index === undefined) return { matched: false, command: "" };
  let command = text.slice(m.index + m[0].length).trim();
  command = command.replace(/^[,;:]+/, "").trim();
  return { matched: true, command };
}

export function isWakeWordSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

type WakeWordHandler = (command: string) => void;
export interface WakeWordListenerOptions {
  onWakeWord: WakeWordHandler;
  onListeningChange?: (listening: boolean) => void;
}

let activeRecognition: unknown = null;
let restartTimer: ReturnType<typeof setTimeout> | null = null;
let restartDelay = 1000;

const getRecognitionConstructor = (): (new () => unknown) | undefined => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition) as (new () => unknown) | undefined;
};

const speechRecognitionSupported = (): boolean => typeof getRecognitionConstructor() !== "undefined";

export const playWakeWordBeep = (): void => {
  try {
    const w = window as unknown as Record<string, unknown>;
    const Ctor = (w.AudioContext ?? w.webkitAudioContext) as unknown;
    if (typeof Ctor !== "function") return;
    const ctx = new (Ctor as new () => AudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.2);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
  } catch {
    // áudio indisponível: ignora
  }
};

const speakWithSpeechSynthesis = (text: string, lang = "pt-BR"): void => {
  try {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    synth.speak(utterance);
  } catch {
    // síntese indisponível: ignora
  }
};

export const speakText = speakWithSpeechSynthesis;

const clearRestartTimer = (): void => {
  if (restartTimer !== null) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
};

const scheduleRestart = (): void => {
  clearRestartTimer();
  restartDelay = Math.min(restartDelay * 2, 10000);
  restartTimer = setTimeout(() => {
    if (activeRecognition) void (activeRecognition as { start: () => void }).start();
  }, restartDelay);
};

export function stopWakeWordListening(): void {
  clearRestartTimer();
  activeRecognition = null;
  try {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // ignora
  }
}

export function startWakeWordListening(options: WakeWordListenerOptions): () => void {
  const stop = () => stopWakeWordListening();
  if (!speechRecognitionSupported()) {
    options.onListeningChange?.(false);
    return stop;
  }
  let finalTranscript = "";
  const handleResult = (event: unknown) => {
    const e = event as { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> };
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) {
        finalTranscript += res[0].transcript;
        const match = detectWakeWord(finalTranscript);
        if (match.matched) {
          options.onWakeWord(match.command || "Ei BrewCraft");
          finalTranscript = "";
        }
      }
    }
  };
  const Ctor = getRecognitionConstructor() as new () => {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    onresult: ((event: unknown) => void) | null;
    onend: (() => void) | null;
    onerror: ((event: unknown) => void) | null;
    start: () => void;
    stop: () => void;
  };
  const rec = new Ctor();
  rec.lang = "pt-BR";
  rec.continuous = true;
  rec.interimResults = true;
  rec.onresult = handleResult;
  rec.onend = () => {
    scheduleRestart();
  };
  rec.onerror = () => {
    // silencio/micropermissao: a reinício com backoff mantém a escuta
  };
  activeRecognition = rec;
  options.onListeningChange?.(true);
  try {
    rec.start();
  } catch {
    options.onListeningChange?.(false);
    return stop;
  }
  return stop;
}
