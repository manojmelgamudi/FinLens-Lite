import { FinanceDataset } from '../types/finance';
import { formatCurrency, formatDateDisplay, getTodayISO } from './calculations';
import { computePeopleUpcomingFeed } from './peopleModel';
import { loadReminders } from './reminders';
import { getUpcomingRecurringDueItems } from './expenseTracker';

export const NOTIFICATION_PREFS_STORAGE_KEY = 'finlens_notification_prefs_v1';
export const SENT_NOTIFICATIONS_STORAGE_KEY = 'finlens_sent_notifications_v1';
export const NOTIFICATION_PREFS_UPDATED_EVENT = 'finlens:notification-prefs-updated';

export interface NotificationPrefs {
  enabled: boolean;
  paymentAlerts: boolean; // Due in 3 days and due today
  reminderAlerts: boolean; // Exact reminder date & time
  recurringAlerts: boolean; // Recurring subscriptions due in next 7 days
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  enabled: true,
  paymentAlerts: true,
  reminderAlerts: true,
  recurringAlerts: true,
};

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export interface NotificationEnvironment {
  supported: boolean;
  permission: NotificationPermissionState;
  swSupported: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  needsIOSHomeScreen: boolean;
}

export interface PWANotificationClickPayload {
  kind?: 'agreement' | 'reminder' | 'recurring' | 'test';
  agreementId?: string;
  occurrenceId?: string;
  reminderId?: string;
  recurringPlanId?: string;
}

interface SentLogMap {
  [key: string]: number; // epoch ms when sent
}

const MAX_SENT_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function getNotificationEnvironment(): NotificationEnvironment {
  if (typeof window === 'undefined') {
    return {
      supported: false,
      permission: 'unsupported',
      swSupported: false,
      isIOS: false,
      isStandalone: false,
      needsIOSHomeScreen: false,
    };
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const platform = typeof navigator !== 'undefined' ? navigator.platform : '';
  const maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);

  const isStandalone =
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

  const supported = typeof window.Notification !== 'undefined';
  const swSupported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

  let permission: NotificationPermissionState = 'unsupported';
  if (supported) {
    permission = Notification.permission as NotificationPermissionState;
  }

  return {
    supported,
    permission,
    swSupported,
    isIOS,
    isStandalone,
    needsIOSHomeScreen: isIOS && !isStandalone && !supported,
  };
}

export function loadNotificationPrefs(): NotificationPrefs {
  if (typeof window === 'undefined') return DEFAULT_NOTIFICATION_PREFS;
  try {
    const raw = window.localStorage.getItem(NOTIFICATION_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_NOTIFICATION_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      paymentAlerts: typeof parsed.paymentAlerts === 'boolean' ? parsed.paymentAlerts : true,
      reminderAlerts: typeof parsed.reminderAlerts === 'boolean' ? parsed.reminderAlerts : true,
      recurringAlerts: typeof parsed.recurringAlerts === 'boolean' ? parsed.recurringAlerts : true,
    };
  } catch {
    return DEFAULT_NOTIFICATION_PREFS;
  }
}

export function saveNotificationPrefs(next: NotificationPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(NOTIFICATION_PREFS_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(NOTIFICATION_PREFS_UPDATED_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function updateNotificationPrefs(partial: Partial<NotificationPrefs>): NotificationPrefs {
  const current = loadNotificationPrefs();
  const next: NotificationPrefs = { ...current, ...partial };
  saveNotificationPrefs(next);
  return next;
}

export function clearNotificationStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(NOTIFICATION_PREFS_STORAGE_KEY);
    window.localStorage.removeItem(SENT_NOTIFICATIONS_STORAGE_KEY);
    window.dispatchEvent(new Event(NOTIFICATION_PREFS_UPDATED_EVENT));
  } catch {
    // ignore
  }
}

function loadSentLog(nowMs: number): SentLogMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SENT_NOTIFICATIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SentLogMap;
    if (!parsed || typeof parsed !== 'object') return {};
    const pruned: SentLogMap = {};
    for (const [k, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && nowMs - ts < MAX_SENT_AGE_MS) {
        pruned[k] = ts;
      }
    }
    return pruned;
  } catch {
    return {};
  }
}

function saveSentLog(log: SentLogMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SENT_NOTIFICATIONS_STORAGE_KEY, JSON.stringify(log));
  } catch {
    // ignore
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  const env = getNotificationEnvironment();
  if (!env.supported) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      updateNotificationPrefs({ enabled: true });
    } else {
      window.dispatchEvent(new Event(NOTIFICATION_PREFS_UPDATED_EVENT));
    }
    return result as NotificationPermissionState;
  } catch {
    return env.permission;
  }
}

async function getReadyServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) return existing;
    const readyPromise = navigator.serviceWorker.ready;
    const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500));
    return await Promise.race([readyPromise, timeoutPromise]);
  } catch {
    return null;
  }
}

export async function showPWANotification(options: {
  title: string;
  body: string;
  tag: string;
  data?: PWANotificationClickPayload;
  renotify?: boolean;
}): Promise<boolean> {
  const env = getNotificationEnvironment();
  if (!env.supported || env.permission !== 'granted') return false;

  const notifOptions: NotificationOptions & { renotify?: boolean } = {
    body: options.body,
    icon: './pwa-192x192.png',
    badge: './pwa-192x192.png',
    tag: options.tag,
    renotify: Boolean(options.renotify),
    data: options.data || {},
  };

  // Prefer ServiceWorkerRegistration.showNotification (required on Android Chrome & iOS 16.4+ PWA)
  const reg = await getReadyServiceWorkerRegistration();
  if (reg && typeof reg.showNotification === 'function') {
    try {
      await reg.showNotification(options.title, notifOptions);
      return true;
    } catch {
      // Try posting to controller as secondary path
      if (navigator.serviceWorker.controller) {
        try {
          navigator.serviceWorker.controller.postMessage({
            type: 'FINLENS_SHOW_NOTIFICATION',
            title: options.title,
            body: options.body,
            icon: './pwa-192x192.png',
            badge: './pwa-192x192.png',
            tag: options.tag,
            renotify: Boolean(options.renotify),
            data: options.data || {},
          });
          return true;
        } catch {
          // fall through to window Notification
        }
      }
    }
  }

  // Fallback for desktop browsers when no SW is active yet
  try {
    new Notification(options.title, notifOptions);
    return true;
  } catch {
    return false;
  }
}

export async function sendTestPWANotification(): Promise<{ ok: boolean; message: string }> {
  const env = getNotificationEnvironment();
  if (env.needsIOSHomeScreen) {
    return {
      ok: false,
      message: 'Add FinLens to your iPhone Home Screen first to enable notifications.',
    };
  }
  if (!env.supported) {
    return {
      ok: false,
      message: 'Notifications are not supported in this browser.',
    };
  }
  if (env.permission === 'denied') {
    return {
      ok: false,
      message: 'Notifications are blocked. Allow them in your browser or device settings.',
    };
  }
  if (env.permission === 'default') {
    const nextPerm = await requestNotificationPermission();
    if (nextPerm !== 'granted') {
      return {
        ok: false,
        message: 'Notification permission was not granted.',
      };
    }
  }

  const shown = await showPWANotification({
    title: 'FinLens',
    body: 'Notifications are active for upcoming payments and reminders.',
    tag: `finlens-test-${Date.now()}`,
    data: { kind: 'test' },
    renotify: true,
  });

  return shown
    ? { ok: true, message: 'Test notification sent.' }
    : { ok: false, message: 'Could not display notification on this device.' };
}

function parseLocalDate(isoDate: string): Date | null {
  const clean = (isoDate || '').slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function parseLocalDateTime(isoDate: string, hhmm: string): Date | null {
  const base = parseLocalDate(isoDate);
  if (!base) return null;
  const [hh, mm] = (hhmm || '').split(':').map(Number);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
  base.setHours(hh, mm, 0, 0);
  return base;
}

function toLocalDateISO(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export async function evaluateAndDispatchNotifications(params: {
  dataset: FinanceDataset;
  now?: Date;
  onInAppNotify?: (title: string, body: string) => void;
}): Promise<number> {
  const { dataset, onInAppNotify } = params;
  const now = params.now || new Date();
  const nowMs = now.getTime();
  const todayISO = toLocalDateISO(now) || getTodayISO();

  const env = getNotificationEnvironment();
  const prefs = loadNotificationPrefs();
  if (!prefs.enabled) return 0;

  const canShowSystem = env.supported && env.permission === 'granted';
  const sentLog = loadSentLog(nowMs);
  let sentCount = 0;

  const pendingDispatch: Array<{
    key: string;
    title: string;
    body: string;
    data: PWANotificationClickPayload;
  }> = [];

  // 1. Upcoming Payment Alerts (due in 3 days and today)
  if (prefs.paymentAlerts) {
    const todayDate = parseLocalDate(todayISO);
    const todayMs = todayDate ? todayDate.getTime() : 0;
    const { activeItems } = computePeopleUpcomingFeed(dataset, todayISO);
    const numFmt = dataset.settings.numberFormat;
    const dateFmt = dataset.settings.dateFormat;

    for (const item of activeItems) {
      if (item.status === 'Paid' || item.status === 'Skipped') continue;
      if (item.remainingAmount <= 0.01) continue;
      const dueDateObj = parseLocalDate(item.dueDate);
      if (!dueDateObj || !todayMs) continue;

      const diffDays = Math.round((dueDateObj.getTime() - todayMs) / 86400000);
      const dueISO = item.dueDate.slice(0, 10);
      const amtText = formatCurrency(item.remainingAmount, item.currency, numFmt);
      const dateText = formatDateDisplay(dueISO, dateFmt);

      if (diffDays === 0) {
        const key = `pay:${item.id}:today:${dueISO}`;
        if (!sentLog[key]) {
          pendingDispatch.push({
            key,
            title: 'Payment Due Today',
            body: `${item.personName} · ${item.agreementTitle} (${amtText}) is due today.`,
            data: { kind: 'agreement', agreementId: item.agreementId, occurrenceId: item.id },
          });
        }
      } else if (diffDays > 0 && diffDays <= 3) {
        // Fires on day -3 (or first open inside the 3-day window)
        const key = `pay:${item.id}:3d:${dueISO}`;
        if (!sentLog[key]) {
          const dayLabel = diffDays === 1 ? '1 day' : `${diffDays} days`;
          pendingDispatch.push({
            key,
            title: `Payment Due in ${dayLabel}`,
            body: `${item.personName} · ${item.agreementTitle} (${amtText}) is due on ${dateText}.`,
            data: { kind: 'agreement', agreementId: item.agreementId, occurrenceId: item.id },
          });
        }
      }
    }
  }

  // 1b. Recurring Payment Alerts (subscriptions & bills due in next 7 days or today/overdue)
  if (prefs.recurringAlerts) {
    const numFmt = dataset.settings.numberFormat;
    const dateFmt = dataset.settings.dateFormat;
    const dueRecurring = getUpcomingRecurringDueItems(7, todayISO);

    for (const item of dueRecurring) {
      const { plan, dueDate, diffDays, isOverdue } = item;
      const amtText = formatCurrency(plan.amount, plan.currency, numFmt);
      const dateText = formatDateDisplay(dueDate, dateFmt);

      if (isOverdue || diffDays === 0) {
        const key = `rec:${plan.id}:today:${dueDate}`;
        if (!sentLog[key]) {
          pendingDispatch.push({
            key,
            title: isOverdue ? 'Recurring Payment Overdue' : 'Recurring Payment Due Today',
            body: isOverdue
              ? `${plan.title} (${amtText}) was due on ${dateText}.`
              : `${plan.title} (${amtText}) is due today.`,
            data: { kind: 'recurring', recurringPlanId: plan.id },
          });
        }
      } else {
        const key = `rec:${plan.id}:7d:${dueDate}`;
        if (!sentLog[key]) {
          const dayLabel = diffDays === 1 ? 'tomorrow' : `in ${diffDays} days`;
          pendingDispatch.push({
            key,
            title: `Upcoming Recurring Payment`,
            body: `${plan.title} (${amtText}) is due ${dayLabel} (${dateText}).`,
            data: { kind: 'recurring', recurringPlanId: plan.id },
          });
        }
      }
    }
  }

  // 2. Reminders Alerts (exact date & time, or once on due date for all-day reminders)
  if (prefs.reminderAlerts) {
    const reminders = loadReminders();
    for (const r of reminders) {
      if (r.completed || !r.dueDate) continue;
      const cleanTitle = r.title.trim();
      if (!cleanTitle) continue;

      if (r.dueTime) {
        const scheduled = parseLocalDateTime(r.dueDate, r.dueTime);
        if (!scheduled) continue;
        const deltaMs = nowMs - scheduled.getTime();
        // Fire once the exact minute arrives (and catch up missed alerts from the last 24h)
        if (deltaMs >= 0 && deltaMs <= 24 * 60 * 60 * 1000) {
          const key = `rem:${r.id}:${r.dueDate}:${r.dueTime}`;
          if (!sentLog[key]) {
            const timeLabel = scheduled.toLocaleTimeString([], {
              hour: 'numeric',
              minute: '2-digit',
            });
            pendingDispatch.push({
              key,
              title: cleanTitle,
              body: r.notes.trim() || `Reminder · ${timeLabel}`,
              data: { kind: 'reminder', reminderId: r.id },
            });
          }
        }
      } else if (r.dueDate === todayISO) {
        const key = `rem:${r.id}:${r.dueDate}:allday`;
        if (!sentLog[key]) {
          pendingDispatch.push({
            key,
            title: cleanTitle,
            body: r.notes.trim() || 'Reminder scheduled for today',
            data: { kind: 'reminder', reminderId: r.id },
          });
        }
      }
    }
  }

  if (pendingDispatch.length === 0) return 0;

  for (const item of pendingDispatch) {
    sentLog[item.key] = nowMs;
    if (canShowSystem) {
      await showPWANotification({
        title: item.title,
        body: item.body,
        tag: item.key,
        data: item.data,
      });
      sentCount += 1;
    } else if (onInAppNotify) {
      onInAppNotify(item.title, item.body);
      sentCount += 1;
    }
  }

  saveSentLog(sentLog);
  return sentCount;
}

export function getNextTimedReminderDelayMs(now: Date = new Date()): number | null {
  const prefs = loadNotificationPrefs();
  if (!prefs.enabled || !prefs.reminderAlerts) return null;

  const nowMs = now.getTime();
  const horizonMs = 24 * 60 * 60 * 1000;
  const sentLog = loadSentLog(nowMs);
  const reminders = loadReminders();

  let soonestDelay: number | null = null;
  for (const r of reminders) {
    if (r.completed || !r.dueDate || !r.dueTime) continue;
    const key = `rem:${r.id}:${r.dueDate}:${r.dueTime}`;
    if (sentLog[key]) continue;
    const scheduled = parseLocalDateTime(r.dueDate, r.dueTime);
    if (!scheduled) continue;
    const delay = scheduled.getTime() - nowMs;
    if (delay > 0 && delay <= horizonMs) {
      const buffered = Math.max(500, delay + 250);
      if (soonestDelay === null || buffered < soonestDelay) {
        soonestDelay = buffered;
      }
    }
  }

  return soonestDelay;
}
