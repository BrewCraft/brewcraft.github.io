import { useEffect, useRef, useState } from "react";
import { isWakeWordSupported, playWakeWordBeep, startWakeWordListening, stopWakeWordListening } from "@/lib/wake-word";
import { readSettings, saveSettings } from "@/lib/settings";

export interface UseWakeWordResult {
  enabled: boolean;
  listening: boolean;
  toggleEnabled: () => void;
}

export function useWakeWord(onWakeWord?: (command: string) => void): UseWakeWordResult {
  const [enabled, setEnabled] = useState(() => readSettings().wakeWordEnabled === true);
  const [listening, setListening] = useState(false);
  const onWakeWordRef = useRef(onWakeWord);
  onWakeWordRef.current = onWakeWord;

  useEffect(() => {
    if (!enabled) {
      stopWakeWordListening();
      setListening(false);
      return;
    }
    if (!isWakeWordSupported()) return;
    const stop = startWakeWordListening({
      onListeningChange: setListening,
      onWakeWord: (command) => {
        playWakeWordBeep();
        onWakeWordRef.current?.(command);
      },
    });
    return () => stop();
  }, [enabled]);

  const toggleEnabled = () => {
    const next = !enabled;
    setEnabled(next);
    saveSettings({ wakeWordEnabled: next });
  };

  return { enabled, listening, toggleEnabled };
}
