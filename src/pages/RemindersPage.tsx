import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CalendarClock,
  Check,
  ChevronLeft,
  Flag,
  Inbox,
  Info,
  List as ListIcon,
  Plus,
  Repeat,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { getTodayISO } from '../utils/calculations';
import { BottomSheet } from '../components/common/BottomSheet';
import {
  createReminderId,
  formatReminderDueLabel,
  getNextRepeatDate,
  isReminderOverdue,
  loadReminderLists,
  loadReminders,
  REMINDER_COLOR_STYLES,
  ReminderItem,
  ReminderList,
  ReminderListColorId,
  ReminderPriority,
  ReminderRepeat,
  saveReminderLists,
  saveReminders,
} from '../utils/reminders';

type SmartListId = 'today' | 'scheduled' | 'all' | 'flagged' | 'completed';
type ActiveViewId = SmartListId | string;

const LIST_COLOR_OPTIONS: ReminderListColorId[] = [
  'blue',
  'red',
  'orange',
  'amber',
  'green',
  'purple',
  'rose',
];

function priorityPrefix(priority: ReminderPriority): string {
  if (priority === 'high') return '!!! ';
  if (priority === 'medium') return '!! ';
  if (priority === 'low') return '! ';
  return '';
}

export const RemindersPage: React.FC = () => {
  const { pushToast } = useFinance();
  const todayISO = getTodayISO();

  const [lists, setLists] = useState<ReminderList[]>(() => loadReminderLists());
  const [reminders, setReminders] = useState<ReminderItem[]>(() => loadReminders());
  const [activeView, setActiveView] = useState<ActiveViewId>('today');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCompletedInList, setShowCompletedInList] = useState(false);

  // Quick inline "+ New Reminder" composer
  const [quickAdding, setQuickAdding] = useState(false);
  const [quickTitle, setQuickTitle] = useState('');
  const quickInputRef = useRef<HTMLInputElement | null>(null);

  // Add List modal
  const [addListOpen, setAddListOpen] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [newListColor, setNewListColor] = useState<ReminderListColorId>('blue');

  // Reminder Details modal
  const [editingReminder, setEditingReminder] = useState<ReminderItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editDueTime, setEditDueTime] = useState('');
  const [editRepeat, setEditRepeat] = useState<ReminderRepeat>('none');
  const [editPriority, setEditPriority] = useState<ReminderPriority>('none');
  const [editFlagged, setEditFlagged] = useState(false);
  const [editListId, setEditListId] = useState('reminders');
  const [confirmDeleteRemId, setConfirmDeleteRemId] = useState<string | null>(null);
  const [confirmClearCompleted, setConfirmClearCompleted] = useState(false);

  useEffect(() => {
    saveReminderLists(lists);
  }, [lists]);

  useEffect(() => {
    saveReminders(reminders);
  }, [reminders]);

  const listMap = useMemo(() => new Map(lists.map((l) => [l.id, l])), [lists]);

  const smartCounts = useMemo(() => {
    let today = 0;
    let scheduled = 0;
    let all = 0;
    let flagged = 0;
    let completed = 0;

    for (const r of reminders) {
      if (r.completed) {
        completed += 1;
        continue;
      }
      all += 1;
      if (r.flagged) flagged += 1;
      if (r.dueDate) {
        scheduled += 1;
        if (r.dueDate <= todayISO) today += 1;
      }
    }
    return { today, scheduled, all, flagged, completed };
  }, [reminders, todayISO]);

  const visibleReminders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reminders
      .filter((r) => {
        if (q) {
          const matchesSearch =
            r.title.toLowerCase().includes(q) || r.notes.toLowerCase().includes(q);
          if (!matchesSearch) return false;
          if (activeView === 'completed') return r.completed;
          return showCompletedInList || !r.completed;
        }

        if (activeView === 'completed') return r.completed;
        if (!showCompletedInList && r.completed) return false;

        if (activeView === 'today') return Boolean(r.dueDate) && r.dueDate <= todayISO;
        if (activeView === 'scheduled') return Boolean(r.dueDate);
        if (activeView === 'flagged') return r.flagged;
        if (activeView === 'all') return true;
        return r.listId === activeView;
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        if (activeView === 'completed') {
          return (b.completedAt || b.updatedAt).localeCompare(a.completedAt || a.updatedAt);
        }
        if (a.dueDate && b.dueDate) {
          const d = a.dueDate.localeCompare(b.dueDate);
          if (d !== 0) return d;
          const t = (a.dueTime || '99:99').localeCompare(b.dueTime || '99:99');
          if (t !== 0) return t;
        } else if (a.dueDate && !b.dueDate) {
          return -1;
        } else if (!a.dueDate && b.dueDate) {
          return 1;
        }
        const prioOrder: Record<ReminderPriority, number> = {
          high: 0,
          medium: 1,
          low: 2,
          none: 3,
        };
        if (prioOrder[a.priority] !== prioOrder[b.priority]) {
          return prioOrder[a.priority] - prioOrder[b.priority];
        }
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [reminders, activeView, searchQuery, showCompletedInList, todayISO]);

  const activeMeta = useMemo(() => {
    if (searchQuery.trim()) {
      return {
        title: 'Search',
        colorClass: 'text-[#1D1D1F] dark:text-[#F5F5F7]',
        accentBg: 'bg-[#007AFF] dark:bg-[#0A84FF]',
      };
    }
    switch (activeView) {
      case 'today':
        return {
          title: 'Today',
          colorClass: 'text-[#007AFF] dark:text-[#0A84FF]',
          accentBg: 'bg-[#007AFF] dark:bg-[#0A84FF]',
        };
      case 'scheduled':
        return {
          title: 'Scheduled',
          colorClass: 'text-[#FF3B30] dark:text-[#FF453A]',
          accentBg: 'bg-[#FF3B30] dark:bg-[#FF453A]',
        };
      case 'all':
        return {
          title: 'All',
          colorClass: 'text-[#1D1D1F] dark:text-[#F5F5F7]',
          accentBg: 'bg-[#1D1D1F] dark:bg-[#F5F5F7]',
        };
      case 'flagged':
        return {
          title: 'Flagged',
          colorClass: 'text-[#FF9500] dark:text-[#FF9F0A]',
          accentBg: 'bg-[#FF9500] dark:bg-[#FF9F0A]',
        };
      case 'completed':
        return {
          title: 'Completed',
          colorClass: 'text-[#6E6E73] dark:text-[#98989D]',
          accentBg: 'bg-[#8E8E93]',
        };
      default: {
        const list = listMap.get(activeView);
        const st = REMINDER_COLOR_STYLES[list?.color || 'blue'];
        return {
          title: list?.name || 'Reminders',
          colorClass: st.text,
          accentBg: st.bg,
        };
      }
    }
  }, [activeView, listMap, searchQuery]);

  const selectView = (viewId: ActiveViewId) => {
    setActiveView(viewId);
    setConfirmClearCompleted(false);
    setQuickAdding(false);
    setQuickTitle('');
    setMobileDetailOpen(true);
  };

  const openQuickAdd = () => {
    setMobileDetailOpen(true);
    setQuickAdding(true);
    window.setTimeout(() => quickInputRef.current?.focus(), 40);
  };

  const handleQuickAddSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const title = quickTitle.trim();
    if (!title) {
      setQuickAdding(false);
      return;
    }
    const now = new Date().toISOString();
    const isCustomList =
      activeView !== 'today' &&
      activeView !== 'scheduled' &&
      activeView !== 'all' &&
      activeView !== 'flagged' &&
      activeView !== 'completed' &&
      listMap.has(activeView);

    const created: ReminderItem = {
      id: createReminderId('rem'),
      listId: isCustomList ? activeView : 'reminders',
      title,
      notes: '',
      dueDate: activeView === 'today' || activeView === 'scheduled' ? todayISO : '',
      dueTime: '',
      repeat: 'none',
      priority: 'none',
      flagged: activeView === 'flagged',
      completed: false,
      createdAt: now,
      updatedAt: now,
    };
    setReminders((prev) => [created, ...prev]);
    setQuickTitle('');
    window.setTimeout(() => quickInputRef.current?.focus(), 20);
  };

  const handleToggleComplete = (item: ReminderItem) => {
    const now = new Date().toISOString();
    // Repeating reminders advance to the next due occurrence automatically when checked off
    if (!item.completed && item.repeat !== 'none' && item.dueDate) {
      const nextDue = getNextRepeatDate(item.dueDate, item.repeat);
      const completedCopy: ReminderItem = {
        ...item,
        id: createReminderId('rem'),
        completed: true,
        completedAt: now,
        repeat: 'none',
        updatedAt: now,
      };
      setReminders((prev) => [
        completedCopy,
        ...prev.map((r) =>
          r.id === item.id ? { ...r, dueDate: nextDue, updatedAt: now } : r
        ),
      ]);
      pushToast('success', `Scheduled next repeat for ${nextDue}`);
      return;
    }

    setReminders((prev) =>
      prev.map((r) =>
        r.id === item.id
          ? {
              ...r,
              completed: !r.completed,
              completedAt: !r.completed ? now : undefined,
              updatedAt: now,
            }
          : r
      )
    );
  };

  const handleToggleFlag = (item: ReminderItem) => {
    const now = new Date().toISOString();
    setReminders((prev) =>
      prev.map((r) =>
        r.id === item.id ? { ...r, flagged: !r.flagged, updatedAt: now } : r
      )
    );
  };

  const openDetails = (item: ReminderItem) => {
    setEditingReminder(item);
    setEditTitle(item.title);
    setEditNotes(item.notes);
    setEditDueDate(item.dueDate);
    setEditDueTime(item.dueTime);
    setEditRepeat(item.repeat);
    setEditPriority(item.priority);
    setEditFlagged(item.flagged);
    setEditListId(item.listId);
    setConfirmDeleteRemId(null);
  };

  const handleSaveDetails = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReminder) return;
    const title = editTitle.trim();
    if (!title) return;
    const now = new Date().toISOString();
    setReminders((prev) =>
      prev.map((r) =>
        r.id === editingReminder.id
          ? {
              ...r,
              title,
              notes: editNotes.trim(),
              dueDate: editDueDate,
              dueTime: editDueDate ? editDueTime : '',
              repeat: editDueDate ? editRepeat : 'none',
              priority: editPriority,
              flagged: editFlagged,
              listId: editListId,
              updatedAt: now,
            }
          : r
      )
    );
    setEditingReminder(null);
  };

  const handleDeleteReminder = (id: string) => {
    setReminders((prev) => prev.filter((r) => r.id !== id));
    setEditingReminder(null);
    setConfirmDeleteRemId(null);
  };

  const handleClearCompleted = () => {
    setReminders((prev) => prev.filter((r) => !r.completed));
    setConfirmClearCompleted(false);
    pushToast('info', 'Cleared completed reminders');
  };

  const handleAddList = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newListName.trim();
    if (!name) return;
    const created: ReminderList = {
      id: createReminderId('list'),
      name,
      color: newListColor,
    };
    setLists((prev) => [...prev, created]);
    setNewListName('');
    setNewListColor('blue');
    setAddListOpen(false);
    selectView(created.id);
  };

  const handleDeleteList = (listId: string) => {
    const target = lists.find((l) => l.id === listId);
    if (!target || target.isDefault) return;
    setReminders((prev) =>
      prev.map((r) => (r.listId === listId ? { ...r, listId: 'reminders' } : r))
    );
    setLists((prev) => prev.filter((l) => l.id !== listId));
    if (activeView === listId) setActiveView('today');
  };

  const activeCustomList =
    activeView !== 'today' &&
    activeView !== 'scheduled' &&
    activeView !== 'all' &&
    activeView !== 'flagged' &&
    activeView !== 'completed'
      ? listMap.get(activeView) || null
      : null;

  const smartCards: Array<{
    id: SmartListId;
    label: string;
    count: number;
    icon: React.ReactNode;
    badgeBg: string;
  }> = [
    {
      id: 'today',
      label: 'Today',
      count: smartCounts.today,
      icon: <Calendar className="w-4 h-4 text-white" strokeWidth={2.2} />,
      badgeBg: 'bg-[#007AFF] dark:bg-[#0A84FF]',
    },
    {
      id: 'scheduled',
      label: 'Scheduled',
      count: smartCounts.scheduled,
      icon: <CalendarClock className="w-4 h-4 text-white" strokeWidth={2.2} />,
      badgeBg: 'bg-[#FF3B30] dark:bg-[#FF453A]',
    },
    {
      id: 'all',
      label: 'All',
      count: smartCounts.all,
      icon: <Inbox className="w-4 h-4 text-white" strokeWidth={2.2} />,
      badgeBg: 'bg-[#1D1D1F] dark:bg-[#48484A]',
    },
    {
      id: 'flagged',
      label: 'Flagged',
      count: smartCounts.flagged,
      icon: <Flag className="w-4 h-4 text-white" strokeWidth={2.2} />,
      badgeBg: 'bg-[#FF9500] dark:bg-[#FF9F0A]',
    },
  ];

  return (
    <>
      <div className="flex flex-1 w-full min-h-[calc(100vh-8.5rem)] lg:min-h-[calc(100vh-3.5rem)]">
        {/* LEFT SIDEBAR — Apple Reminders Overview (hidden on mobile when viewing a list) */}
        <section
          className={`${
            mobileDetailOpen ? 'hidden md:flex' : 'flex'
          } flex-col w-full md:w-[300px] lg:w-[320px] shrink-0 md:border-r border-[#E5E5EA]/70 dark:border-white/[0.08] bg-transparent`}
        >
          <div className="px-4 pt-3.5 pb-6 space-y-4 flex-1 overflow-y-auto">
            {/* Top Action Row with Add New Reminder on Top Right */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setAddListOpen(true)}
                className="text-[14px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 transition"
              >
                Add List
              </button>
              <button
                type="button"
                onClick={openQuickAdd}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#007AFF] dark:bg-[#0A84FF] text-white text-[13px] font-semibold hover:opacity-90 active:scale-[0.98] transition"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                <span>New Reminder</span>
              </button>
            </div>

            {/* Search Bar */}
            <div className="relative">
              <Search className="w-4 h-4 text-[#86868B] dark:text-[#8E8E93] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search"
                className="w-full h-9 rounded-[11px] pl-9 pr-8 text-[14px] bg-black/[0.06] dark:bg-white/[0.08] text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/35 dark:focus:ring-[#0A84FF]/35"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Smart List 2×2 Grid (Exact Apple Reminders style) */}
            <div className="grid grid-cols-2 gap-2.5">
              {smartCards.map((card) => {
                const selected = !searchQuery.trim() && activeView === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      selectView(card.id);
                    }}
                    className={`rounded-[16px] p-3 text-left transition flex flex-col justify-between gap-2.5 ${
                      selected
                        ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white shadow-sm'
                        : 'bg-white/95 dark:bg-[#2C2C2E]/90 border border-[#E5E5EA]/70 dark:border-white/[0.06] text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-white dark:hover:bg-[#3A3A3C]/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <div
                        className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 ${
                          selected ? 'bg-white/25' : card.badgeBg
                        }`}
                      >
                        {card.icon}
                      </div>
                      <span className="text-[22px] font-bold tracking-tight leading-none tabular-nums">
                        {card.count}
                      </span>
                    </div>
                    <span
                      className={`text-[13px] font-semibold leading-tight ${
                        selected ? 'text-white' : 'text-[#6E6E73] dark:text-[#98989D]'
                      }`}
                    >
                      {card.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Completed Row */}
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                selectView('completed');
              }}
              className={`w-full rounded-[14px] px-3.5 py-2.5 flex items-center justify-between gap-3 transition ${
                !searchQuery.trim() && activeView === 'completed'
                  ? 'bg-[#8E8E93]/25 dark:bg-white/[0.14] text-[#1D1D1F] dark:text-[#F5F5F7]'
                  : 'bg-white/95 dark:bg-[#2C2C2E]/90 border border-[#E5E5EA]/70 dark:border-white/[0.06] text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-white dark:hover:bg-[#3A3A3C]/70'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="h-7 w-7 rounded-full bg-[#8E8E93] flex items-center justify-center shrink-0">
                  <Check className="w-4 h-4 text-white" strokeWidth={2.5} />
                </span>
                <span className="text-[14px] font-semibold">Completed</span>
              </span>
              <span className="text-[14px] font-semibold text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                {smartCounts.completed}
              </span>
            </button>

            {/* My Lists */}
            <div className="space-y-2 pt-1">
              <p className="px-1 text-[12px] font-bold tracking-tight text-[#6E6E73] dark:text-[#98989D]">
                My Lists
              </p>
              <div className="rounded-[16px] bg-white/95 dark:bg-[#2C2C2E]/90 border border-[#E5E5EA]/70 dark:border-white/[0.06] divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.07] overflow-hidden">
                {lists.map((list) => {
                  const colorStyle = REMINDER_COLOR_STYLES[list.color] || REMINDER_COLOR_STYLES.blue;
                  const count = reminders.filter(
                    (r) => r.listId === list.id && !r.completed
                  ).length;
                  const selected = !searchQuery.trim() && activeView === list.id;
                  return (
                    <button
                      key={list.id}
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        selectView(list.id);
                      }}
                      className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition ${
                        selected
                          ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/20'
                          : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span
                          className={`h-7 w-7 rounded-full ${colorStyle.bg} flex items-center justify-center shrink-0`}
                        >
                          <ListIcon className="w-3.5 h-3.5 text-white" strokeWidth={2.4} />
                        </span>
                        <span className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                          {list.name}
                        </span>
                      </span>
                      <span className="text-[14px] text-[#86868B] dark:text-[#8E8E93] tabular-nums shrink-0">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT PANE — Active Reminder List */}
        <section
          className={`${
            mobileDetailOpen ? 'flex' : 'hidden md:flex'
          } flex-col flex-1 min-w-0 bg-white/55 dark:bg-transparent`}
        >
          {/* List Header */}
          <div className="px-4 sm:px-6 pt-3.5 pb-3 border-b border-[#E5E5EA]/70 dark:border-white/[0.08] flex flex-col gap-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setMobileDetailOpen(false)}
                className="md:hidden inline-flex items-center gap-0.5 text-[15px] font-medium text-[#007AFF] dark:text-[#0A84FF]"
              >
                <ChevronLeft className="w-5 h-5 -ml-1" />
                <span>Lists</span>
              </button>

              <div className="flex items-center gap-2 ml-auto">
                {activeView !== 'completed' && (
                  <button
                    type="button"
                    onClick={() => setShowCompletedInList((v) => !v)}
                    className="text-[12px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 transition px-2 py-1 rounded-full"
                  >
                    {showCompletedInList ? 'Hide Completed' : 'Show Completed'}
                  </button>
                )}

                {activeView === 'completed' && smartCounts.completed > 0 && (
                  confirmClearCompleted ? (
                    <button
                      type="button"
                      onClick={handleClearCompleted}
                      className="text-[12px] font-semibold text-white bg-[#FF3B30] dark:bg-[#FF453A] px-3 py-1 rounded-full transition"
                    >
                      Confirm Clear
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearCompleted(true)}
                      className="text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A] hover:opacity-80 transition px-2 py-1 rounded-full"
                    >
                      Clear Completed
                    </button>
                  )
                )}

                {activeCustomList && !activeCustomList.isDefault && (
                  <button
                    type="button"
                    onClick={() => handleDeleteList(activeCustomList.id)}
                    className="h-8 w-8 rounded-full flex items-center justify-center text-[#86868B] hover:text-[#FF3B30] dark:hover:text-[#FF453A] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition"
                    aria-label={`Delete ${activeCustomList.name} list`}
                    title="Delete list"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}

                {activeView !== 'completed' && (
                  <button
                    type="button"
                    onClick={openQuickAdd}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#007AFF] dark:bg-[#0A84FF] text-white text-[13px] font-semibold hover:opacity-90 active:scale-[0.98] transition shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                    <span>New Reminder</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <h2 className={`text-[28px] font-bold tracking-tight truncate ${activeMeta.colorClass}`}>
                {activeMeta.title}
              </h2>
              <span className="text-[24px] font-light text-[#86868B] dark:text-[#8E8E93] tabular-nums shrink-0">
                {visibleReminders.length}
              </span>
            </div>
          </div>

          {/* Reminder Rows */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-2 pb-10">
            {/* Inline Quick-Add Composer at top right below header */}
            {quickAdding && (
              <form
                onSubmit={handleQuickAddSubmit}
                className="py-3 flex items-center gap-3 border-b border-[#E5E5EA]/75 dark:border-white/[0.08]"
              >
                <span className="h-[22px] w-[22px] rounded-full border-[1.8px] border-[#C7C7CC] dark:border-[#636366] shrink-0" />
                <input
                  ref={quickInputRef}
                  type="text"
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setQuickTitle('');
                      setQuickAdding(false);
                    }
                  }}
                  onBlur={() => {
                    if (quickTitle.trim()) {
                      handleQuickAddSubmit();
                    } else {
                      setQuickAdding(false);
                    }
                  }}
                  placeholder="New Reminder"
                  className="flex-1 bg-transparent text-[15px] text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#8E8E93] focus:outline-none"
                />
              </form>
            )}
            {visibleReminders.length === 0 && !quickAdding ? (
              <div className="py-16 text-center space-y-2">
                <p className="text-[15px] font-semibold text-[#6E6E73] dark:text-[#98989D]">
                  {searchQuery
                    ? 'No matching reminders'
                    : activeView === 'completed'
                    ? 'No Completed Reminders'
                    : 'No Reminders'}
                </p>
                {activeView !== 'completed' && !searchQuery && (
                  <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93]">
                    Tap New Reminder below to add one.
                  </p>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#E5E5EA]/75 dark:divide-white/[0.08]">
                {visibleReminders.map((item) => {
                  const list = listMap.get(item.listId);
                  const colorStyle = REMINDER_COLOR_STYLES[list?.color || 'blue'];
                  const overdue = isReminderOverdue(item, todayISO);
                  const dueLabel = formatReminderDueLabel(item, todayISO);
                  const showListTag =
                    activeView === 'today' ||
                    activeView === 'scheduled' ||
                    activeView === 'all' ||
                    activeView === 'flagged' ||
                    activeView === 'completed' ||
                    Boolean(searchQuery.trim());

                  return (
                    <div
                      key={item.id}
                      className="py-3 flex items-start gap-3 group"
                    >
                      {/* Apple Reminders Circular Radio Checkbox */}
                      <button
                        type="button"
                        onClick={() => handleToggleComplete(item)}
                        aria-label={item.completed ? 'Mark incomplete' : 'Mark complete'}
                        className={`mt-0.5 h-[22px] w-[22px] rounded-full shrink-0 flex items-center justify-center transition ${
                          item.completed
                            ? `${colorStyle.bg} border border-transparent text-white`
                            : `border-[1.8px] ${colorStyle.border} hover:opacity-75`
                        }`}
                      >
                        {item.completed && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                      </button>

                      {/* Main Content */}
                      <button
                        type="button"
                        onClick={() => openDetails(item)}
                        className="flex-1 min-w-0 text-left space-y-0.5"
                      >
                        <p
                          className={`text-[15px] leading-snug break-words ${
                            item.completed
                              ? 'line-through text-[#86868B] dark:text-[#8E8E93]'
                              : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                          }`}
                        >
                          {item.priority !== 'none' && !item.completed && (
                            <span className="font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                              {priorityPrefix(item.priority)}
                            </span>
                          )}
                          {item.title}
                        </p>

                        {item.notes && (
                          <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] line-clamp-2">
                            {item.notes}
                          </p>
                        )}

                        {(dueLabel || item.repeat !== 'none' || showListTag) && (
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 pt-0.5 text-[12px]">
                            {dueLabel && (
                              <span
                                className={`inline-flex items-center gap-1 tabular-nums ${
                                  overdue
                                    ? 'text-[#FF3B30] dark:text-[#FF453A] font-medium'
                                    : 'text-[#86868B] dark:text-[#8E8E93]'
                                }`}
                              >
                                <Calendar className="w-3 h-3" />
                                {dueLabel}
                              </span>
                            )}
                            {item.repeat !== 'none' && (
                              <span className="inline-flex items-center gap-1 text-[#86868B] dark:text-[#8E8E93] capitalize">
                                <Repeat className="w-3 h-3" />
                                {item.repeat}
                              </span>
                            )}
                            {showListTag && list && (
                              <span className="inline-flex items-center gap-1.5 text-[#86868B] dark:text-[#8E8E93]">
                                <span className={`h-2 w-2 rounded-full ${colorStyle.dot}`} />
                                {list.name}
                              </span>
                            )}
                          </div>
                        )}
                      </button>

                      {/* Right Actions: Info + Flag */}
                      <div className="flex items-center gap-1 shrink-0 pt-0.5">
                        <button
                          type="button"
                          onClick={() => openDetails(item)}
                          className="h-7 w-7 rounded-full flex items-center justify-center text-[#007AFF] dark:text-[#0A84FF] opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] transition"
                          aria-label="Reminder details"
                        >
                          <Info className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleFlag(item)}
                          className={`h-7 w-7 rounded-full flex items-center justify-center transition ${
                            item.flagged
                              ? 'text-[#FF9500] dark:text-[#FF9F0A]'
                              : 'text-[#C7C7CC] dark:text-[#48484A] hover:text-[#FF9500]'
                          }`}
                          aria-label={item.flagged ? 'Remove flag' : 'Flag reminder'}
                        >
                          <Flag
                            className="w-4 h-4"
                            fill={item.flagged ? 'currentColor' : 'none'}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

          </div>
        </section>
      </div>

      {/* Add List Modal */}
      <BottomSheet
        open={addListOpen}
        onClose={() => setAddListOpen(false)}
        title="New List"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddListOpen(false)}
              className="apple-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="add-reminder-list-form"
              disabled={!newListName.trim()}
              className="apple-btn-primary disabled:opacity-35"
            >
              Done
            </button>
          </div>
        }
      >
        <form id="add-reminder-list-form" onSubmit={handleAddList} className="space-y-5">
          <div className="flex flex-col items-center gap-3 pt-1">
            <div
              className={`h-16 w-16 rounded-full ${REMINDER_COLOR_STYLES[newListColor].bg} flex items-center justify-center shadow-sm`}
            >
              <ListIcon className="w-8 h-8 text-white" strokeWidth={2.2} />
            </div>
            <input
              type="text"
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder="List Name"
              autoFocus
              className="apple-input text-center font-semibold text-[17px]"
            />
          </div>

          <div className="flex items-center justify-center gap-3">
            {LIST_COLOR_OPTIONS.map((c) => {
              const selected = newListColor === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewListColor(c)}
                  aria-label={`${c} color`}
                  className={`h-8 w-8 rounded-full ${REMINDER_COLOR_STYLES[c].bg} transition ${
                    selected ? 'ring-2 ring-offset-2 ring-[#86868B] scale-110' : 'hover:scale-105'
                  }`}
                />
              );
            })}
          </div>
        </form>
      </BottomSheet>

      {/* Reminder Details Modal */}
      <BottomSheet
        open={Boolean(editingReminder)}
        onClose={() => {
          setEditingReminder(null);
          setConfirmDeleteRemId(null);
        }}
        title="Details"
        footer={
          editingReminder ? (
            <div className="flex items-center justify-between gap-2">
              {confirmDeleteRemId === editingReminder.id ? (
                <button
                  type="button"
                  onClick={() => handleDeleteReminder(editingReminder.id)}
                  className="apple-btn-danger text-[13px] h-9 px-3.5"
                >
                  Confirm Delete
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteRemId(editingReminder.id)}
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] px-2 py-1.5 rounded-full hover:bg-[#FF3B30]/10 transition"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete</span>
                </button>
              )}
              <button
                type="submit"
                form="edit-reminder-form"
                disabled={!editTitle.trim()}
                className="apple-btn-primary h-9 px-5 text-[13px] disabled:opacity-35"
              >
                Done
              </button>
            </div>
          ) : undefined
        }
      >
        <form id="edit-reminder-form" onSubmit={handleSaveDetails} className="space-y-4">
          <div className="rounded-[16px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Title"
              className="w-full px-4 py-3 bg-transparent text-[15px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none"
            />
            <textarea
              rows={2}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="Notes"
              className="w-full px-4 py-2.5 bg-transparent text-[14px] text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none resize-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="apple-label">Date</label>
              <input
                type="date"
                value={editDueDate}
                onChange={(e) => setEditDueDate(e.target.value)}
                className="apple-input"
              />
            </div>
            <div>
              <label className="apple-label">Time</label>
              <input
                type="time"
                value={editDueTime}
                disabled={!editDueDate}
                onChange={(e) => setEditDueTime(e.target.value)}
                className="apple-input disabled:opacity-40"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="apple-label">Repeat</label>
              <select
                value={editRepeat}
                disabled={!editDueDate}
                onChange={(e) => setEditRepeat(e.target.value as ReminderRepeat)}
                className="apple-input disabled:opacity-40"
              >
                <option value="none">Never</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <div>
              <label className="apple-label">Priority</label>
              <select
                value={editPriority}
                onChange={(e) => setEditPriority(e.target.value as ReminderPriority)}
                className="apple-input"
              >
                <option value="none">None</option>
                <option value="low">Low (!)</option>
                <option value="medium">Medium (!!)</option>
                <option value="high">High (!!!)</option>
              </select>
            </div>
          </div>

          <div className="rounded-[16px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2.5 text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                <Flag className="w-4 h-4 text-[#FF9500] dark:text-[#FF9F0A]" />
                Flag
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={editFlagged}
                onClick={() => setEditFlagged((v) => !v)}
                className={`w-11 h-6 rounded-full p-0.5 transition ${
                  editFlagged ? 'bg-[#34C759] dark:bg-[#30D158]' : 'bg-[#C7C7CC] dark:bg-[#48484A]'
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                    editFlagged ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="px-4 py-2.5 flex items-center justify-between gap-3">
              <span className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                List
              </span>
              <select
                value={editListId}
                onChange={(e) => setEditListId(e.target.value)}
                className="bg-transparent text-right text-[14px] font-medium text-[#007AFF] dark:text-[#0A84FF] focus:outline-none"
              >
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </form>
      </BottomSheet>
    </>
  );
};
