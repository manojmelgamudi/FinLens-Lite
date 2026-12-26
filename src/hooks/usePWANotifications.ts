import { useEffect, useRef } from 'react';
import { FinanceDataset } from '../types/finance';
import {
  evaluateAndDispatchNotifications,
  getNextTimedReminderDelayMs,
  NOTIFICATION_PREFS_UPDATED_EVENT,
  PWANotificationClickPayload,
} from '../utils/pwaNotifications';
import { REMINDERS_UPDATED_EVENT } from '../utils/reminders';
import { EXPENSES_UPDATED_EVENT } from '../utils/expenseTracker';

interface UsePWANotificationsParams {
  active: boolean;
  dataset: FinanceDataset;
  pushToast: (type: 'success' | 'error' | 'info', text: string) => void;
  onOpenAgreement: (agreementId: string, occurrenceId?: string) => void;
  onOpenReminders: () => void;
  onOpenExpenses?: () => void;
}

export function usePWANotifications({
  active,
  dataset,
  pushToast,
  onOpenAgreement,
  onOpenReminders,
  onOpenExpenses,
}: UsePWANotificationsParams): void {
  const datasetRef = useRef(dataset);
  datasetRef.current = dataset;

  const pushToastRef = useRef(pushToast);
  pushToastRef.current = pushToast;

  const onOpenAgreementRef = useRef(onOpenAgreement);
  onOpenAgreementRef.current = onOpenAgreement;

  const onOpenRemindersRef = useRef(onOpenReminders);
  onOpenRemindersRef.current = onOpenReminders;

  const onOpenExpensesRef = useRef(onOpenExpenses);
  onOpenExpensesRef.current = onOpenExpenses;

  useEffect(() => {
    if (!active) return;

    let timerId: number | null = null;
    let intervalId: number | null = null;
    let cancelled = false;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNextReminder = () => {
      clearTimer();
      const delay = getNextTimedReminderDelayMs();
      if (delay === null) return;
      timerId = window.setTimeout(() => {
        timerId = null;
        if (!cancelled) {
          void runCheck();
        }
      }, delay);
    };

    const runCheck = async () => {
      if (cancelled) return;
      await evaluateAndDispatchNotifications({
        dataset: datasetRef.current,
        onInAppNotify: (title, body) => {
          pushToastRef.current('info', `${title}: ${body}`);
        },
      });
      if (!cancelled) {
        scheduleNextReminder();
      }
    };

    void runCheck();

    // Periodic safety check every 30s for date rollovers & newly due alerts
    intervalId = window.setInterval(() => {
      void runCheck();
    }, 30_000);

    const handleTrigger = () => {
      void runCheck();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runCheck();
      }
    };

    const handleSWMessage = (event: MessageEvent) => {
      const msg = event?.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'FINLENS_NOTIFICATION_CLICK') {
        const payload = (msg.payload || {}) as PWANotificationClickPayload;
        if (payload.kind === 'agreement' && payload.agreementId) {
          onOpenAgreementRef.current(payload.agreementId, payload.occurrenceId);
        } else if (payload.kind === 'reminder') {
          onOpenRemindersRef.current();
        } else if (payload.kind === 'recurring') {
          onOpenExpensesRef.current?.();
        }
      }
    };

    window.addEventListener(REMINDERS_UPDATED_EVENT, handleTrigger);
    window.addEventListener(EXPENSES_UPDATED_EVENT, handleTrigger);
    window.addEventListener(NOTIFICATION_PREFS_UPDATED_EVENT, handleTrigger);
    window.addEventListener('focus', handleTrigger);
    document.addEventListener('visibilitychange', handleVisibility);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSWMessage);
    }

    return () => {
      cancelled = true;
      clearTimer();
      if (intervalId !== null) window.clearInterval(intervalId);
      window.removeEventListener(REMINDERS_UPDATED_EVENT, handleTrigger);
      window.removeEventListener(EXPENSES_UPDATED_EVENT, handleTrigger);
      window.removeEventListener(NOTIFICATION_PREFS_UPDATED_EVENT, handleTrigger);
      window.removeEventListener('focus', handleTrigger);
      document.removeEventListener('visibilitychange', handleVisibility);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSWMessage);
      }
    };
  }, [active, dataset]);
}
