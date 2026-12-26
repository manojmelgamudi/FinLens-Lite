export const REMINDERS_STORAGE_KEY = 'finlens_reminders_v1';
export const REMINDER_LISTS_STORAGE_KEY = 'finlens_reminder_lists_v1';

export type ReminderPriority = 'none' | 'low' | 'medium' | 'high';
export type ReminderRepeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export type ReminderListColorId =
  | 'blue'
  | 'red'
  | 'orange'
  | 'amber'
  | 'green'
  | 'purple'
  | 'rose';

export interface ReminderList {
  id: string;
  name: string;
  color: ReminderListColorId;
  isDefault?: boolean;
}

export interface ReminderItem {
  id: string;
  listId: string;
  title: string;
  notes: string;
  dueDate: string; // YYYY-MM-DD or ''
  dueTime: string; // HH:mm or ''
  repeat: ReminderRepeat;
  priority: ReminderPriority;
  flagged: boolean;
  completed: boolean;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export const REMINDER_COLOR_STYLES: Record<
  ReminderListColorId,
  {
    bg: string;
    text: string;
    border: string;
    dot: string;
  }
> = {
  blue: {
    bg: 'bg-[#007AFF] dark:bg-[#0A84FF]',
    text: 'text-[#007AFF] dark:text-[#0A84FF]',
    border: 'border-[#007AFF] dark:border-[#0A84FF]',
    dot: 'bg-[#007AFF] dark:bg-[#0A84FF]',
  },
  red: {
    bg: 'bg-[#FF3B30] dark:bg-[#FF453A]',
    text: 'text-[#FF3B30] dark:text-[#FF453A]',
    border: 'border-[#FF3B30] dark:border-[#FF453A]',
    dot: 'bg-[#FF3B30] dark:bg-[#FF453A]',
  },
  orange: {
    bg: 'bg-[#FF9500] dark:bg-[#FF9F0A]',
    text: 'text-[#FF9500] dark:text-[#FF9F0A]',
    border: 'border-[#FF9500] dark:border-[#FF9F0A]',
    dot: 'bg-[#FF9500] dark:bg-[#FF9F0A]',
  },
  amber: {
    bg: 'bg-[#D99B00] dark:bg-[#FFD60A]',
    text: 'text-[#C98A00] dark:text-[#FFD60A]',
    border: 'border-[#D99B00] dark:border-[#FFD60A]',
    dot: 'bg-[#D99B00] dark:bg-[#FFD60A]',
  },
  green: {
    bg: 'bg-[#34C759] dark:bg-[#30D158]',
    text: 'text-[#34C759] dark:text-[#30D158]',
    border: 'border-[#34C759] dark:border-[#30D158]',
    dot: 'bg-[#34C759] dark:bg-[#30D158]',
  },
  purple: {
    bg: 'bg-[#AF52DE] dark:bg-[#BF5AF2]',
    text: 'text-[#AF52DE] dark:text-[#BF5AF2]',
    border: 'border-[#AF52DE] dark:border-[#BF5AF2]',
    dot: 'bg-[#AF52DE] dark:bg-[#BF5AF2]',
  },
  rose: {
    bg: 'bg-[#FF2D55] dark:bg-[#FF375F]',
    text: 'text-[#FF2D55] dark:text-[#FF375F]',
    border: 'border-[#FF2D55] dark:border-[#FF375F]',
    dot: 'bg-[#FF2D55] dark:bg-[#FF375F]',
  },
};

export const DEFAULT_REMINDER_LISTS: ReminderList[] = [
  { id: 'reminders', name: 'Reminders', color: 'blue', isDefault: true },
  { id: 'bills', name: 'Bills & Payments', color: 'red' },
  { id: 'investments', name: 'Investments', color: 'green' },
  { id: 'taxes', name: 'Taxes & Follow-ups', color: 'orange' },
];

export function createReminderId(prefix = 'rem'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function loadReminderLists(): ReminderList[] {
  if (typeof window === 'undefined') return DEFAULT_REMINDER_LISTS;
  try {
    const raw = window.localStorage.getItem(REMINDER_LISTS_STORAGE_KEY);
    if (!raw) return DEFAULT_REMINDER_LISTS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_REMINDER_LISTS;
    const hasDefault = parsed.some((l) => l && l.id === 'reminders');
    return hasDefault ? parsed : [DEFAULT_REMINDER_LISTS[0], ...parsed];
  } catch {
    return DEFAULT_REMINDER_LISTS;
  }
}

export function saveReminderLists(lists: ReminderList[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REMINDER_LISTS_STORAGE_KEY, JSON.stringify(lists));
  } catch {
    // ignore storage quota errors silently
  }
}

export function loadReminders(): ReminderItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(REMINDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r) => r && typeof r.id === 'string')
      .map((r) => ({
        id: r.id,
        listId: typeof r.listId === 'string' && r.listId ? r.listId : 'reminders',
        title: typeof r.title === 'string' ? r.title : '',
        notes: typeof r.notes === 'string' ? r.notes : '',
        dueDate: typeof r.dueDate === 'string' ? r.dueDate : '',
        dueTime: typeof r.dueTime === 'string' ? r.dueTime : '',
        repeat: (r.repeat as ReminderRepeat) || 'none',
        priority: (r.priority as ReminderPriority) || 'none',
        flagged: Boolean(r.flagged),
        completed: Boolean(r.completed),
        completedAt: typeof r.completedAt === 'string' ? r.completedAt : undefined,
        createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
        updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

export const REMINDERS_UPDATED_EVENT = 'finlens:reminders-updated';

export function saveReminders(items: ReminderItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new Event(REMINDERS_UPDATED_EVENT));
  } catch {
    // ignore storage quota errors silently
  }
}

export function clearRemindersStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(REMINDERS_STORAGE_KEY);
    window.localStorage.removeItem(REMINDER_LISTS_STORAGE_KEY);
    window.dispatchEvent(new Event(REMINDERS_UPDATED_EVENT));
  } catch {
    // ignore
  }
}

export function getNextRepeatDate(dueDate: string, repeat: ReminderRepeat): string {
  if (!dueDate || repeat === 'none') return dueDate;
  const [y, m, d] = dueDate.split('-').map(Number);
  if (!y || !m || !d) return dueDate;
  const next = new Date(y, m - 1, d);
  if (repeat === 'daily') next.setDate(next.getDate() + 1);
  else if (repeat === 'weekly') next.setDate(next.getDate() + 7);
  else if (repeat === 'monthly') next.setMonth(next.getMonth() + 1);
  else if (repeat === 'yearly') next.setFullYear(next.getFullYear() + 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(
    next.getDate()
  ).padStart(2, '0')}`;
}

export function isReminderOverdue(item: ReminderItem, todayISO: string): boolean {
  if (item.completed || !item.dueDate) return false;
  if (item.dueDate < todayISO) return true;
  if (item.dueDate === todayISO && item.dueTime) {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;
    return item.dueTime < hhmm;
  }
  return false;
}

export function formatReminderDueLabel(
  item: ReminderItem,
  todayISO: string
): string {
  if (!item.dueDate) return '';
  const [y, m, d] = item.dueDate.split('-').map(Number);
  const [ty, tm, td] = todayISO.split('-').map(Number);
  const dueMs = new Date(y, m - 1, d).getTime();
  const todayMs = new Date(ty, tm - 1, td).getTime();
  const diffDays = Math.round((dueMs - todayMs) / 86400000);

  let dateLabel = '';
  if (diffDays === 0) dateLabel = 'Today';
  else if (diffDays === 1) dateLabel = 'Tomorrow';
  else if (diffDays === -1) dateLabel = 'Yesterday';
  else {
    dateLabel = new Date(y, m - 1, d).toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      ...(y !== ty ? { year: 'numeric' } : {}),
    });
  }

  if (item.dueTime) {
    const [hh, mm] = item.dueTime.split(':').map(Number);
    const t = new Date(y, m - 1, d, hh || 0, mm || 0).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
    return `${dateLabel}, ${t}`;
  }
  return dateLabel;
}
