import React, { useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, BellRing, Check, CheckCircle2, FastForward, ChevronRight, Repeat, Share } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { formatCurrency, formatDateDisplay, getTodayISO } from '../../utils/calculations';
import { computePeopleUpcomingFeed, PeopleUpcomingItem } from '../../utils/peopleModel';
import {
  EXPENSES_UPDATED_EVENT,
  getUpcomingRecurringDueItems,
  logRecurringPayment,
  RECURRING_FREQUENCY_LABEL,
} from '../../utils/expenseTracker';
import {
  getNotificationEnvironment,
  loadNotificationPrefs,
  NOTIFICATION_PREFS_UPDATED_EVENT,
  requestNotificationPermission,
} from '../../utils/pwaNotifications';
import { BottomSheet } from '../common/BottomSheet';

interface NotificationCentreProps {
  onOpenAgreement: (agreementId: string, occurrenceId?: string) => void;
  onOpenExpenses?: (tab?: 'all' | 'expense' | 'income' | 'recurring') => void;
}

export const NotificationCentre: React.FC<NotificationCentreProps> = ({
  onOpenAgreement,
  onOpenExpenses,
}) => {
  const { dataset, performSyncAction, pushToast } = useFinance();
  const [open, setOpen] = useState(false);
  const [notifTick, setNotifTick] = useState(0);
  const [expenseTick, setExpenseTick] = useState(0);
  const todayISO = getTodayISO();
  const numFmt = dataset.settings.numberFormat;

  useEffect(() => {
    const sync = () => setNotifTick((t) => t + 1);
    const syncExp = () => setExpenseTick((t) => t + 1);
    window.addEventListener(NOTIFICATION_PREFS_UPDATED_EVENT, sync);
    window.addEventListener(EXPENSES_UPDATED_EVENT, syncExp);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener(NOTIFICATION_PREFS_UPDATED_EVENT, sync);
      window.removeEventListener(EXPENSES_UPDATED_EVENT, syncExp);
      window.removeEventListener('focus', sync);
    };
  }, []);

  const notifEnv = useMemo(() => getNotificationEnvironment(), [notifTick, open]);
  const notifPrefs = useMemo(() => loadNotificationPrefs(), [notifTick, open]);

  const handleEnableAlerts = async () => {
    const perm = await requestNotificationPermission();
    setNotifTick((t) => t + 1);
    if (perm === 'granted') {
      pushToast('success', 'Device notifications enabled.');
    } else if (perm === 'denied') {
      pushToast('error', 'Notifications blocked. Enable them in browser settings.');
    }
  };

  const { activeItems } = useMemo(
    () => computePeopleUpcomingFeed(dataset, todayISO),
    [dataset, todayISO]
  );

  const next7DaysISO = useMemo(() => {
    const [y, m, d] = todayISO.split('-').map(Number);
    const endDate = new Date(y, m - 1, d + 7);
    return `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}`;
  }, [todayISO]);

  // Single unified list: past overdue + upcoming payments due within the next 7 days only.
  // Once a payment is logged (Paid / remaining <= 0.01) or skipped, it is removed automatically.
  const notificationItems = useMemo(
    () =>
      activeItems.filter((i) => {
        if (i.status === 'Paid' || i.status === 'Skipped') return false;
        if (i.remainingAmount <= 0.01) return false;
        const due = (i.dueDate || '').slice(0, 10);
        return Boolean(due) && due <= next7DaysISO;
      }),
    [activeItems, next7DaysISO]
  );

  const recurringItems = useMemo(
    () => getUpcomingRecurringDueItems(7, todayISO),
    [todayISO, expenseTick, open]
  );

  // Exact count of overdue + next 7 days payments + recurring due in next 7 days
  const notificationCount = notificationItems.length + recurringItems.length;

  const handleSkip = async (item: PeopleUpcomingItem) => {
    if (!item.canSkip) return;
    await performSyncAction(
      'skipPeopleOccurrence',
      {
        kind: item.kind === 'interest' ? 'interest' : 'installment',
        occurrenceId: item.id,
        agreementId: item.agreementId,
      },
      `Skipped ${item.label} for ${item.personName}`
    );
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative apple-btn-icon"
        aria-label={
          notificationCount > 0
            ? `Notifications (${notificationCount})`
            : 'Notifications'
        }
        title="Notifications"
      >
        <Bell className="w-[18px] h-[18px]" strokeWidth={1.9} />
        {notificationCount > 0 && (
          <span className="absolute top-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FF3B30] dark:bg-[#FF453A] text-white text-[9px] font-semibold leading-none flex items-center justify-center tabular-nums">
            {notificationCount}
          </span>
        )}
      </button>

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Notifications"
        subtitle="Overdue & next 7 days payment reminders"
      >
        <div className="space-y-4">
          {notifEnv.needsIOSHomeScreen ? (
            <div className="rounded-[16px] lg-well border px-3.5 py-3 flex items-start gap-2.5 text-[12px] text-[#6E6E73] dark:text-[#98989D]">
              <Share className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF] shrink-0 mt-0.5" />
              <p className="leading-snug">
                On iPhone/iPad, tap <strong>Share → Add to Home Screen</strong> to receive real-time payment &amp; reminder alerts.
              </p>
            </div>
          ) : notifEnv.supported && notifEnv.permission === 'default' ? (
            <div className="rounded-[16px] lg-well border px-3.5 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-[10px] bg-[#007AFF]/12 dark:bg-[#0A84FF]/18 flex items-center justify-center shrink-0">
                  <BellRing className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                    Turn on device alerts
                  </p>
                  <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] truncate">
                    3 days before &amp; due today, plus reminders
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleEnableAlerts}
                className="apple-btn-primary-sm shrink-0"
              >
                Enable
              </button>
            </div>
          ) : notifEnv.supported && notifEnv.permission === 'denied' ? (
            <div className="rounded-[16px] lg-well border px-3.5 py-2.5 flex items-center gap-2.5 text-[12px] text-[#6E6E73] dark:text-[#98989D]">
              <BellOff className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A] shrink-0" />
              <span>Notifications are blocked in your browser or device settings.</span>
            </div>
          ) : notifEnv.supported && notifEnv.permission === 'granted' && !notifPrefs.enabled ? (
            <div className="rounded-[16px] lg-well border px-3.5 py-2.5 flex items-center gap-2.5 text-[12px] text-[#6E6E73] dark:text-[#98989D]">
              <BellOff className="w-4 h-4 shrink-0" />
              <span>Device alerts are paused in Settings → Notifications.</span>
            </div>
          ) : null}

          {notificationItems.length === 0 && recurringItems.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-[#34C759]/80 mx-auto" />
              <p className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                All caught up
              </p>
              <p className="text-[13px] text-[#6E6E73] dark:text-[#98989D]">
                No overdue payments, recurring bills, or upcoming payments in the next 7 days.
              </p>
            </div>
          ) : (
            <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
              {recurringItems.map(({ plan, dueDate, diffDays, isOverdue }) => (
                <div
                  key={`rec-${plan.id}`}
                  className="px-4 py-3.5 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenExpenses?.('recurring');
                    }}
                    className="min-w-0 flex-1 text-left space-y-0.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Repeat className="w-3.5 h-3.5 text-[#AF52DE] dark:text-[#BF5AF2] shrink-0" />
                      <p className="text-[14px] font-medium truncate text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {plan.title}
                      </p>
                      <span
                        className={`apple-badge shrink-0 ${
                          isOverdue
                            ? 'bg-[#FF3B30]/12 text-[#FF3B30] dark:text-[#FF453A]'
                            : diffDays === 0
                            ? 'bg-[#FF9F0A]/14 text-[#FF9F0A]'
                            : 'bg-[#AF52DE]/12 text-[#AF52DE] dark:text-[#BF5AF2]'
                        }`}
                      >
                        {isOverdue ? 'Overdue' : diffDays === 0 ? 'Today' : `In ${diffDays}d`}
                      </span>
                    </div>
                    <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] tabular-nums truncate">
                      Recurring · {RECURRING_FREQUENCY_LABEL[plan.frequency]} · Due{' '}
                      {formatDateDisplay(dueDate, dataset.settings.dateFormat)} ·{' '}
                      {formatCurrency(plan.amount, plan.currency, numFmt)}
                    </p>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const res = logRecurringPayment(plan.id, todayISO);
                        if (res) {
                          pushToast(
                            'success',
                            `Paid ${plan.title} · Next due ${formatDateDisplay(
                              res.plan.nextDueDate,
                              dataset.settings.dateFormat
                            )}`
                          );
                        }
                      }}
                      className="apple-btn-icon h-8 w-8 text-[#34C759] dark:text-[#30D158]"
                      title="Mark paid"
                      aria-label={`Mark ${plan.title} paid`}
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpenExpenses?.('recurring');
                      }}
                      className="apple-btn-icon h-8 w-8"
                      aria-label="Open recurring payments"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
              {notificationItems.map((item) => (
                <div
                  key={item.id}
                  className="px-4 py-3.5 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenAgreement(item.agreementId, item.id);
                    }}
                    className="min-w-0 flex-1 text-left space-y-0.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <p className="text-[14px] font-medium truncate text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {item.personName} · {item.agreementTitle}
                      </p>
                      <span
                        className={`apple-badge shrink-0 ${
                          item.status === 'Overdue'
                            ? 'bg-[#FF3B30]/12 text-[#FF3B30] dark:text-[#FF453A]'
                            : item.status === 'Partial'
                            ? 'bg-[#FF9F0A]/14 text-[#FF9F0A]'
                            : item.status === 'Pending'
                            ? 'bg-[#007AFF]/12 text-[#007AFF] dark:text-[#0A84FF]'
                            : 'bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#6E6E73] dark:text-[#98989D]'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] tabular-nums truncate">
                      {item.direction} · {item.label} · Due{' '}
                      {formatDateDisplay(item.dueDate, dataset.settings.dateFormat)} ·{' '}
                      {formatCurrency(item.remainingAmount, item.currency, numFmt)}
                    </p>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {item.canSkip && (
                      <button
                        type="button"
                        onClick={() => handleSkip(item)}
                        className="apple-btn-icon h-8 w-8"
                        title="Skip this payment"
                      >
                        <FastForward className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpenAgreement(item.agreementId, item.id);
                      }}
                      className="apple-btn-icon h-8 w-8"
                      aria-label="Open transaction"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </BottomSheet>
    </>
  );
};
