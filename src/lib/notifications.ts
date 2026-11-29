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
