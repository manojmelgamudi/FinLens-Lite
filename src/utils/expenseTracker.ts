import { CurrencyCode } from '../types/finance';
import { convertCurrency, getTodayISO, roundCurrency } from './calculations';

export const EXPENSE_ENTRIES_STORAGE_KEY = 'finlens_expense_entries_v1';
export const RECURRING_PLANS_STORAGE_KEY = 'finlens_recurring_plans_v1';
export const EXPENSES_UPDATED_EVENT = 'finlens:expenses-updated';

export type ExpenseEntryType = 'expense' | 'income' | 'recurring';
export type RecurringFrequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface ExpenseEntry {
  id: string;
  type: ExpenseEntryType;
  title: string;
  amount: number;
  currency: CurrencyCode;
  date: string; // YYYY-MM-DD
  paymentMethod: string;
  notes: string;
  recurringPlanId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringPlan {
  id: string;
  title: string;
  amount: number;
  currency: CurrencyCode;
  frequency: RecurringFrequency;
  startDate: string; // YYYY-MM-DD
  nextDueDate: string; // YYYY-MM-DD
  paymentMethod: string;
  notes: string;
  status: 'active' | 'paused';
  createdAt: string;
  updatedAt: string;
}

export interface UpcomingRecurringDueItem {
  plan: RecurringPlan;
  dueDate: string;
  diffDays: number; // < 0 overdue, 0 today, 1..7 upcoming
  isOverdue: boolean;
}

export const RECURRING_FREQUENCY_LABEL: Record<RecurringFrequency, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

function createExpenseId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function emitExpensesUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(EXPENSES_UPDATED_EVENT));
  }
}

export function loadExpenseEntries(): ExpenseEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(EXPENSE_ENTRIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => e && typeof e.id === 'string')
      .map((e) => ({
        id: e.id,
        type: e.type === 'income' || e.type === 'recurring' ? e.type : 'expense',
        title: typeof e.title === 'string' ? e.title : '',
        amount: Number(e.amount) || 0,
        currency: (typeof e.currency === 'string' && e.currency ? e.currency : 'INR') as CurrencyCode,
        date: typeof e.date === 'string' && e.date ? e.date.slice(0, 10) : getTodayISO(),
        paymentMethod: typeof e.paymentMethod === 'string' ? e.paymentMethod : '',
        notes: typeof e.notes === 'string' ? e.notes : '',
        recurringPlanId: typeof e.recurringPlanId === 'string' ? e.recurringPlanId : undefined,
        createdAt: typeof e.createdAt === 'string' ? e.createdAt : new Date().toISOString(),
        updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

export function saveExpenseEntries(entries: ExpenseEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EXPENSE_ENTRIES_STORAGE_KEY, JSON.stringify(entries));
    emitExpensesUpdated();
  } catch {
    // ignore storage quota errors silently
  }
}

export function loadRecurringPlans(): RecurringPlan[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECURRING_PLANS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p) => p && typeof p.id === 'string')
      .map((p) => ({
        id: p.id,
        title: typeof p.title === 'string' ? p.title : '',
        amount: Number(p.amount) || 0,
        currency: (typeof p.currency === 'string' && p.currency ? p.currency : 'INR') as CurrencyCode,
        frequency:
          p.frequency === 'weekly' ||
          p.frequency === 'monthly' ||
          p.frequency === 'quarterly' ||
          p.frequency === 'yearly'
            ? p.frequency
            : 'monthly',
        startDate: typeof p.startDate === 'string' && p.startDate ? p.startDate.slice(0, 10) : getTodayISO(),
        nextDueDate:
          typeof p.nextDueDate === 'string' && p.nextDueDate
            ? p.nextDueDate.slice(0, 10)
            : advanceRecurringDate(
                typeof p.startDate === 'string' && p.startDate ? p.startDate.slice(0, 10) : getTodayISO(),
                'monthly'
              ),
        paymentMethod: typeof p.paymentMethod === 'string' ? p.paymentMethod : '',
        notes: typeof p.notes === 'string' ? p.notes : '',
        status: p.status === 'paused' ? 'paused' : 'active',
        createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
        updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

export function saveRecurringPlans(plans: RecurringPlan[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RECURRING_PLANS_STORAGE_KEY, JSON.stringify(plans));
    emitExpensesUpdated();
  } catch {
    // ignore storage quota errors silently
  }
}

export function clearExpenseTrackerStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(EXPENSE_ENTRIES_STORAGE_KEY);
    window.localStorage.removeItem(RECURRING_PLANS_STORAGE_KEY);
    emitExpensesUpdated();
  } catch {
    // ignore
  }
}

/**
 * Advances an ISO date by the recurring cycle with proper month-end clamping
 * (e.g., Jan 31 + 1 month -> Feb 28/29 instead of overflowing into March).
 */
export function advanceRecurringDate(isoDate: string, frequency: RecurringFrequency): string {
  const clean = (isoDate || getTodayISO()).slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return clean;

  if (frequency === 'weekly') {
    const dt = new Date(y, m - 1, d + 7);
    return toLocalISO(dt);
  }

  const monthsToAdd = frequency === 'monthly' ? 1 : frequency === 'quarterly' ? 3 : 12;
  const totalMonths = (m - 1) + monthsToAdd;
  const nextYear = y + Math.floor(totalMonths / 12);
  const nextMonth = totalMonths % 12; // 0-indexed
  const maxDayInNextMonth = new Date(nextYear, nextMonth + 1, 0).getDate();
  const nextDay = Math.min(d, maxDayInNextMonth);
  return toLocalISO(new Date(nextYear, nextMonth, nextDay));
}

function toLocalISO(dt: Date): string {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

function parseISOMidnight(isoDate: string): number {
  const [y, m, d] = (isoDate || '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return 0;
  return new Date(y, m - 1, d).getTime();
}

export function createExpenseEntry(input: {
  type: 'expense' | 'income';
  title: string;
  amount: number;
  currency: CurrencyCode;
  date: string;
  paymentMethod: string;
  notes?: string;
}): ExpenseEntry {
  const now = new Date().toISOString();
  const entry: ExpenseEntry = {
    id: createExpenseId('exp'),
    type: input.type,
    title: input.title.trim(),
    amount: roundCurrency(input.amount),
    currency: input.currency,
    date: input.date.slice(0, 10),
    paymentMethod: input.paymentMethod.trim(),
    notes: (input.notes || '').trim(),
    createdAt: now,
    updatedAt: now,
  };
  const existing = loadExpenseEntries();
  saveExpenseEntries([entry, ...existing]);
  return entry;
}

export function updateExpenseEntry(
  id: string,
  patch: Partial<Pick<ExpenseEntry, 'type' | 'title' | 'amount' | 'currency' | 'date' | 'paymentMethod' | 'notes'>>
): ExpenseEntry | null {
  const existing = loadExpenseEntries();
  let updated: ExpenseEntry | null = null;
  const next = existing.map((item) => {
    if (item.id !== id) return item;
    updated = {
      ...item,
      ...patch,
      title: patch.title !== undefined ? patch.title.trim() : item.title,
      amount: patch.amount !== undefined ? roundCurrency(patch.amount) : item.amount,
      date: patch.date !== undefined ? patch.date.slice(0, 10) : item.date,
      paymentMethod:
        patch.paymentMethod !== undefined ? patch.paymentMethod.trim() : item.paymentMethod,
      notes: patch.notes !== undefined ? patch.notes.trim() : item.notes,
      updatedAt: new Date().toISOString(),
    };
    return updated;
  });
  if (updated) saveExpenseEntries(next);
  return updated;
}

export function deleteExpenseEntry(id: string): void {
  const existing = loadExpenseEntries();
  saveExpenseEntries(existing.filter((e) => e.id !== id));
}

/**
 * Starts a recurring subscription: creates the recurring plan with nextDueDate
 * set to the next cycle, AND immediately logs today's initial paid transaction.
 */
export function createRecurringPlan(input: {
  title: string;
  amount: number;
  currency: CurrencyCode;
  frequency: RecurringFrequency;
  startDate: string;
  paymentMethod: string;
  notes?: string;
}): { plan: RecurringPlan; initialEntry: ExpenseEntry } {
  const now = new Date().toISOString();
  const cleanStart = input.startDate.slice(0, 10);
  const planId = createExpenseId('rec');

  const plan: RecurringPlan = {
    id: planId,
    title: input.title.trim(),
    amount: roundCurrency(input.amount),
    currency: input.currency,
    frequency: input.frequency,
    startDate: cleanStart,
    nextDueDate: advanceRecurringDate(cleanStart, input.frequency),
    paymentMethod: input.paymentMethod.trim(),
    notes: (input.notes || '').trim(),
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };

  const initialEntry: ExpenseEntry = {
    id: createExpenseId('exp'),
    type: 'recurring',
    title: plan.title,
    amount: plan.amount,
    currency: plan.currency,
    date: cleanStart,
    paymentMethod: plan.paymentMethod,
    notes: plan.notes,
    recurringPlanId: plan.id,
    createdAt: now,
    updatedAt: now,
  };

  const plans = loadRecurringPlans();
  const entries = loadExpenseEntries();
  // Write both before dispatching event to avoid double renders
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(RECURRING_PLANS_STORAGE_KEY, JSON.stringify([plan, ...plans]));
      window.localStorage.setItem(EXPENSE_ENTRIES_STORAGE_KEY, JSON.stringify([initialEntry, ...entries]));
    }
  } catch {
    // ignore storage errors
  }
  emitExpensesUpdated();
  return { plan, initialEntry };
}

export function updateRecurringPlan(
  id: string,
  patch: Partial<
    Pick<
      RecurringPlan,
      'title' | 'amount' | 'currency' | 'frequency' | 'nextDueDate' | 'paymentMethod' | 'notes' | 'status'
    >
  >
): RecurringPlan | null {
  const plans = loadRecurringPlans();
  let updated: RecurringPlan | null = null;
  const next = plans.map((p) => {
    if (p.id !== id) return p;
    updated = {
      ...p,
      ...patch,
      title: patch.title !== undefined ? patch.title.trim() : p.title,
      amount: patch.amount !== undefined ? roundCurrency(patch.amount) : p.amount,
      nextDueDate: patch.nextDueDate !== undefined ? patch.nextDueDate.slice(0, 10) : p.nextDueDate,
      paymentMethod:
        patch.paymentMethod !== undefined ? patch.paymentMethod.trim() : p.paymentMethod,
      notes: patch.notes !== undefined ? patch.notes.trim() : p.notes,
      updatedAt: new Date().toISOString(),
    };
    return updated;
  });
  if (updated) saveRecurringPlans(next);
  return updated;
}

export function deleteRecurringPlan(id: string): void {
  const plans = loadRecurringPlans();
  saveRecurringPlans(plans.filter((p) => p.id !== id));
}

/**
 * Logs a payment for the current due cycle of a recurring plan and advances
 * nextDueDate to the following cycle.
 */
export function logRecurringPayment(
  planId: string,
  paidDate: string = getTodayISO()
): { plan: RecurringPlan; entry: ExpenseEntry } | null {
  const plans = loadRecurringPlans();
  const target = plans.find((p) => p.id === planId);
  if (!target) return null;

  const now = new Date().toISOString();
  const cleanPaidDate = paidDate.slice(0, 10);

  const entry: ExpenseEntry = {
    id: createExpenseId('exp'),
    type: 'recurring',
    title: target.title,
    amount: target.amount,
    currency: target.currency,
    date: cleanPaidDate,
    paymentMethod: target.paymentMethod,
    notes: target.notes,
    recurringPlanId: target.id,
    createdAt: now,
    updatedAt: now,
  };

  const updatedPlan: RecurringPlan = {
    ...target,
    nextDueDate: advanceRecurringDate(target.nextDueDate, target.frequency),
    updatedAt: now,
  };

  const nextPlans = plans.map((p) => (p.id === planId ? updatedPlan : p));
  const entries = loadExpenseEntries();
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(RECURRING_PLANS_STORAGE_KEY, JSON.stringify(nextPlans));
      window.localStorage.setItem(EXPENSE_ENTRIES_STORAGE_KEY, JSON.stringify([entry, ...entries]));
    }
  } catch {
    // ignore storage errors
  }
  emitExpensesUpdated();
  return { plan: updatedPlan, entry };
}

export function getUpcomingRecurringDueItems(
  daysAhead = 7,
  todayISO: string = getTodayISO()
): UpcomingRecurringDueItem[] {
  const plans = loadRecurringPlans();
  const todayMs = parseISOMidnight(todayISO);
  if (!todayMs) return [];

  const items: UpcomingRecurringDueItem[] = [];
  for (const plan of plans) {
    if (plan.status !== 'active' || !plan.nextDueDate) continue;
    const dueMs = parseISOMidnight(plan.nextDueDate);
    if (!dueMs) continue;
    const diffDays = Math.round((dueMs - todayMs) / 86400000);
    if (diffDays <= daysAhead) {
      items.push({
        plan,
        dueDate: plan.nextDueDate,
        diffDays,
        isOverdue: diffDays < 0,
      });
    }
  }

  return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function monthlyEquivalent(amount: number, frequency: RecurringFrequency): number {
  switch (frequency) {
    case 'weekly':
      return (amount * 52) / 12;
    case 'monthly':
      return amount;
    case 'quarterly':
      return amount / 3;
    case 'yearly':
      return amount / 12;
  }
}

export function getExpenseTrackerSummary(
  entries: ExpenseEntry[],
  plans: RecurringPlan[],
  displayCurrency: CurrencyCode,
  rates: Record<string, number>,
  monthPrefix: string = getTodayISO().slice(0, 7)
): {
  monthlySpent: number;
  monthlyIncome: number;
  monthlyRecurringCommitment: number;
  activeRecurringCount: number;
} {
  let monthlySpent = 0;
  let monthlyIncome = 0;

  for (const e of entries) {
    if (!e.date || e.date.slice(0, 7) !== monthPrefix) continue;
    const amt = convertCurrency(e.amount, e.currency, displayCurrency, rates);
    if (e.type === 'income') monthlyIncome += amt;
    else monthlySpent += amt;
  }

  let monthlyRecurringCommitment = 0;
  let activeRecurringCount = 0;
  for (const p of plans) {
    if (p.status !== 'active') continue;
    activeRecurringCount += 1;
    const amt = convertCurrency(p.amount, p.currency, displayCurrency, rates);
    monthlyRecurringCommitment += monthlyEquivalent(amt, p.frequency);
  }

  return {
    monthlySpent: roundCurrency(monthlySpent),
    monthlyIncome: roundCurrency(monthlyIncome),
    monthlyRecurringCommitment: roundCurrency(monthlyRecurringCommitment),
    activeRecurringCount,
  };
}
