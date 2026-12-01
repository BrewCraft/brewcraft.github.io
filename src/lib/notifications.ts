/** Browser Notification API helpers for open-tab fermentation alerts. */
import { formatAlertConditionLabel, type AlertEvent } from "./fermentation-monitor";

export const NOTIFICATION_LIMITATION_NOTE =
  "Notificações locais funcionam apenas com o BrewCraft aberto no navegador. Notificações com o navegador fechado exigem o serviço auxiliar/backend (Web Push).";

export function isNotificationSupported(): boolean {
  try {
    return typeof window !== "undefined" && "Notification" in window;
  } catch {
    return false;
  }
}

export function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (!isNotificationSupported()) return "unsupported";
  try {
    return Notification.permission;
  } catch {
    return "unsupported";
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  if (!isNotificationSupported()) return "unsupported";
  try {
    if (Notification.permission === "granted") return "granted";
    return await Notification.requestPermission();
  } catch {
    return "unsupported";
  }
}

export function sendLocalAlertNotification(
  event: AlertEvent,
  batchName?: string,
): { sent: boolean; reason?: string } {
  if (!isNotificationSupported()) {
    return { sent: false, reason: "Navegador não suporta notificações locais" };
  }
  if (typeof document === "undefined") {
    return { sent: false, reason: "Disponível apenas com a aplicação aberta no navegador" };
  }
  if (Notification.permission !== "granted") {
    return { sent: false, reason: "Permissão de notificação não concedida" };
  }
  const conditionLabel = formatAlertConditionLabel(event.condition);
  const title = batchName
    ? `BrewCraft · ${conditionLabel} (${batchName})`
    : `BrewCraft · ${conditionLabel}`;
  try {
    new Notification(title, {
      body: event.message,
      tag: `${event.batchId}-${event.condition}`,
    });
    return { sent: true };
  } catch {
    return { sent: false, reason: "Não foi possível exibir notificação neste contexto do navegador" };
  }
}

export function sendTestLocalNotification(): { sent: boolean; reason?: string } {
  return sendLocalAlertNotification({
    id: "test-notification",
    batchId: "test",
    configId: "test",
    triggeredAt: new Date().toISOString(),
    condition: "stabilized",
    message: "Notificações locais do BrewCraft ativas enquanto a aplicação estiver aberta.",
    dismissed: false,
  });
}

let getSubscriptionPromise: Promise<{ getSubscription: () => Promise<PushSubscription | null> }> | null = null;

async function getGetSubscription(): Promise<() => Promise<PushSubscription | null>> {
  if (typeof window === "undefined") {
    throw new Error("Not in browser");
  }
  if (!getSubscriptionPromise) {
    getSubscriptionPromise = import("./pwa").then((m) => ({ getSubscription: m.getSubscription }));
  }
  return getSubscriptionPromise.then(m => m.getSubscription);
}

export async function sendPushNotification(message: string, tag: string): Promise<{ sent: boolean; reason?: string }> {
  try {
    const getSubscription = await getGetSubscription();
    const subscription = await getSubscription();
    if (!subscription) {
      return { sent: false, reason: "Push subscription não disponível" };
    }
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      const registration = await navigator.serviceWorker.ready;
      await registration.active?.postMessage({ type: "PUSH_NOTIFICATION", message, tag });
      return { sent: true };
    }
    return { sent: false, reason: "Service Worker não disponível" };
  } catch (error) {
    if (error instanceof Error && error.message === "Not in browser") {
      return { sent: false, reason: "Push notifications only available in browser environment" };
    }
    return { sent: false, reason: error instanceof Error ? error.message : "Erro ao enviar notificação push" };
  }
}

export async function sendFermentationAlert(
  event: AlertEvent,
  batchName?: string,
): Promise<{ local: { sent: boolean; reason?: string }; push: { sent: boolean; reason?: string } }> {
  const localResult = sendLocalAlertNotification(event, batchName);
  const conditionLabel = formatAlertConditionLabel(event.condition);
  const title = batchName
    ? `BrewCraft · ${conditionLabel} (${batchName})`
    : `BrewCraft · ${conditionLabel}`;
  const pushResult = await sendPushNotification(event.message, `${event.batchId}-${event.condition}`);
  return { local: localResult, push: pushResult };
}

export interface TimerNotificationPayload {
  timerName: string;
  batchName?: string;
  timerId?: string;
  status: "started" | "paused" | "completed";
}

function buildTimerMessage(payload: TimerNotificationPayload): string {
  const { timerName, batchName, status } = payload;
  const batchPart = batchName ? ` (${batchName})` : "";
  switch (status) {
    case "started":
      return `Timer "${timerName}" iniciado${batchPart}.`;
    case "paused":
      return `Timer "${timerName}" pausado${batchPart}.`;
    case "completed":
      return `Timer "${timerName}" finalizado${batchPart}.`;
  }
}

function buildTimerTitle(payload: TimerNotificationPayload): string {
  const { timerName, batchName, status } = payload;
  const batchPart = batchName ? ` (${batchName})` : "";
  const statusLabel = status === "started" ? "Iniciado" : status === "paused" ? "Pausado" : "Finalizado";
  return `BrewCraft · Timer ${statusLabel}: ${timerName}${batchPart}`;
}

export async function sendTimerNotification(
  timerName: string,
  batchName?: string,
  timerId?: string,
  status: "started" | "paused" | "completed" = "completed"
): Promise<{ local: { sent: boolean; reason?: string }; push: { sent: boolean; reason?: string } }> {
  const payload: TimerNotificationPayload = { timerName, batchName, timerId, status };
  const message = buildTimerMessage(payload);
  const title = buildTimerTitle(payload);
  const tag = timerId ? `timer-${timerId}-${status}` : `timer-${timerName}-${status}`;

  const localResult = (() => {
    if (!isNotificationSupported()) {
      return { sent: false, reason: "Navegador não suporta notificações locais" };
    }
    if (typeof document === "undefined") {
      return { sent: false, reason: "Disponível apenas com a aplicação aberta no navegador" };
    }
    if (Notification.permission !== "granted") {
      return { sent: false, reason: "Permissão de notificação não concedida" };
    }
    try {
      new Notification(title, {
        body: message,
        tag,
      });
      return { sent: true };
    } catch {
      return { sent: false, reason: "Não foi possível exibir notificação neste contexto do navegador" };
    }
  })();

  const pushResult = await sendPushNotification(message, tag);
  return { local: localResult, push: pushResult };
}
