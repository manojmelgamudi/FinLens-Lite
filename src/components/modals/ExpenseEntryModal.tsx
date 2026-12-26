import React, { useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { CurrencyCode } from '../../types/finance';
import { formatDateDisplay, getTodayISO } from '../../utils/calculations';
import {
  advanceRecurringDate,
  createExpenseEntry,
  createRecurringPlan,
  deleteExpenseEntry,
  deleteRecurringPlan,
  ExpenseEntry,
  ExpenseEntryType,
  RECURRING_FREQUENCY_LABEL,
  RecurringFrequency,
  RecurringPlan,
  updateExpenseEntry,
  updateRecurringPlan,
} from '../../utils/expenseTracker';
import { BottomSheet } from '../common/BottomSheet';

interface ExpenseEntryModalProps {
  open: boolean;
  onClose: () => void;
  defaultType?: ExpenseEntryType;
  editingEntry?: ExpenseEntry | null;
  editingPlan?: RecurringPlan | null;
}

export const ExpenseEntryModal: React.FC<ExpenseEntryModalProps> = ({
  open,
  onClose,
  defaultType = 'expense',
  editingEntry = null,
  editingPlan = null,
}) => {
  const { dataset, pushToast } = useFinance();
  const dateFmt = dataset.settings.dateFormat;
  const paymentMethods = dataset.lists.paymentMethods?.length
    ? dataset.lists.paymentMethods
    : ['UPI', 'Cash', 'Card', 'Bank Transfer'];
  const currencies = dataset.lists.currencies?.length
    ? dataset.lists.currencies
    : ['INR', 'USD'];

  const [mode, setMode] = useState<ExpenseEntryType>(defaultType);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(
    (dataset.settings.defaultCurrency || 'INR') as CurrencyCode
  );
  const [date, setDate] = useState(getTodayISO());
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [paymentMethod, setPaymentMethod] = useState(paymentMethods[0] || '');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingPlan) {
      setMode('recurring');
      setTitle(editingPlan.title);
      setAmount(String(editingPlan.amount));
      setCurrency(editingPlan.currency);
      setDate(editingPlan.nextDueDate || getTodayISO());
      setFrequency(editingPlan.frequency);
      setPaymentMethod(editingPlan.paymentMethod || paymentMethods[0] || '');
      setNotes(editingPlan.notes || '');
    } else if (editingEntry) {
      setMode(editingEntry.type);
      setTitle(editingEntry.title);
      setAmount(String(editingEntry.amount));
      setCurrency(editingEntry.currency);
      setDate(editingEntry.date || getTodayISO());
      setFrequency('monthly');
      setPaymentMethod(editingEntry.paymentMethod || paymentMethods[0] || '');
      setNotes(editingEntry.notes || '');
    } else {
      setMode(defaultType);
      setTitle('');
      setAmount('');
      setCurrency((dataset.settings.defaultCurrency || 'INR') as CurrencyCode);
      setDate(getTodayISO());
      setFrequency('monthly');
      setPaymentMethod(paymentMethods[0] || '');
      setNotes('');
    }
  }, [open, editingEntry, editingPlan, defaultType, dataset.settings.defaultCurrency]);

  const nextDuePreview = useMemo(() => {
    if (mode !== 'recurring' || editingPlan) return '';
    return advanceRecurringDate(date || getTodayISO(), frequency);
  }, [mode, editingPlan, date, frequency]);

  const isEditing = Boolean(editingEntry || editingPlan);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const numAmount = Number(amount);
    if (!cleanTitle) {
      setError('Enter a name for this entry.');
      return;
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setError('Enter a valid amount greater than 0.');
      return;
    }

    if (editingPlan) {
      updateRecurringPlan(editingPlan.id, {
        title: cleanTitle,
        amount: numAmount,
        currency,
        frequency,
        nextDueDate: date || getTodayISO(),
        paymentMethod,
        notes,
      });
      pushToast('success', `Updated ${cleanTitle}`);
      onClose();
      return;
    }

    if (editingEntry) {
      updateExpenseEntry(editingEntry.id, {
        type: editingEntry.type === 'recurring' ? 'recurring' : mode === 'income' ? 'income' : 'expense',
        title: cleanTitle,
        amount: numAmount,
        currency,
        date: date || getTodayISO(),
        paymentMethod,
        notes,
      });
      pushToast('success', `Updated ${cleanTitle}`);
      onClose();
      return;
    }

    if (mode === 'recurring') {
      const { plan } = createRecurringPlan({
        title: cleanTitle,
        amount: numAmount,
        currency,
        frequency,
        startDate: date || getTodayISO(),
        paymentMethod,
        notes,
      });
      pushToast(
        'success',
        `Started ${plan.title} · Next due ${formatDateDisplay(plan.nextDueDate, dateFmt)}`
      );
    } else {
      createExpenseEntry({
        type: mode,
        title: cleanTitle,
        amount: numAmount,
        currency,
        date: date || getTodayISO(),
        paymentMethod,
        notes,
      });
      pushToast('success', `Added ${mode === 'income' ? 'income' : 'expense'}: ${cleanTitle}`);
    }
    onClose();
  };

  const handleDelete = () => {
    if (editingPlan) {
      deleteRecurringPlan(editingPlan.id);
      pushToast('success', `Deleted ${editingPlan.title}`);
      onClose();
    } else if (editingEntry) {
      deleteExpenseEntry(editingEntry.id);
      pushToast('success', `Deleted ${editingEntry.title}`);
      onClose();
    }
  };

  const modalTitle = editingPlan
    ? 'Edit Recurring Payment'
    : editingEntry
    ? editingEntry.type === 'income'
      ? 'Edit Income'
      : editingEntry.type === 'recurring'
      ? 'Edit Recurring Log'
      : 'Edit Expense'
    : 'New Entry';

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={modalTitle}
      footer={
        <div className="flex items-center justify-between gap-2.5">
          {isEditing ? (
            <button
              type="button"
              onClick={handleDelete}
              className="apple-btn-danger-outline h-10 px-3.5 text-[13px]"
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="apple-btn-secondary h-10 px-4 text-[14px]"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            form="expense-entry-form"
            className="apple-btn-primary h-10 px-5 text-[14px] flex-1 sm:flex-none"
          >
            {isEditing ? 'Save Changes' : mode === 'recurring' ? 'Start Recurring' : 'Save Entry'}
          </button>
        </div>
      }
    >
      <form id="expense-entry-form" onSubmit={handleSubmit} className="space-y-4">
        {!editingPlan && (!editingEntry || editingEntry.type !== 'recurring') && (
          <div className="grid grid-cols-3 p-1 rounded-[14px] bg-black/[0.05] dark:bg-white/[0.08]">
            {(
              (editingEntry
                ? [
                    { id: 'expense', label: 'Expense' },
                    { id: 'income', label: 'Income' },
                  ]
                : [
                    { id: 'expense', label: 'Expense' },
                    { id: 'income', label: 'Income' },
                    { id: 'recurring', label: 'Recurring' },
                  ]) as Array<{ id: ExpenseEntryType; label: string }>
            ).map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={`h-8 rounded-[10px] text-[13px] font-medium transition ${
                    active
                      ? 'bg-white dark:bg-[#2C2C2E] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                      : 'text-[#6E6E73] dark:text-[#98989D]'
                  } ${editingEntry ? 'col-span-1' : ''}`}
                  style={editingEntry ? { gridColumn: opt.id === 'expense' ? 'span 1 / span 1' : 'span 2 / span 2' } : undefined}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        <div>
          <label className="apple-label">
            {mode === 'recurring' ? 'Subscription / Bill Name' : 'Title'}
          </label>
          <input
            type="text"
            autoFocus={!isEditing}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (error) setError('');
            }}
            placeholder={
              mode === 'recurring'
                ? 'e.g., YouTube Premium, Netflix, Rent'
                : mode === 'income'
                ? 'e.g., Salary, Freelance, Cashback'
                : 'e.g., Groceries, Coffee, Fuel'
            }
            className="apple-input"
          />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="apple-label">Amount</label>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (error) setError('');
              }}
              placeholder="0.00"
              className="apple-input tabular-nums"
            />
          </div>
          <div>
            <label className="apple-label">Currency</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="apple-input cursor-pointer"
            >
              {currencies.map((c, idx) => (
                <option key={`${c}-${idx}`} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="apple-label">
              {editingPlan
                ? 'Next Due Date'
                : mode === 'recurring'
                ? 'Start Date'
                : 'Date'}
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="apple-input tabular-nums"
            />
          </div>

          {mode === 'recurring' && !editingEntry ? (
            <div>
              <label className="apple-label">Repeats</label>
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                className="apple-input cursor-pointer"
              >
                {(Object.keys(RECURRING_FREQUENCY_LABEL) as RecurringFrequency[]).map((f) => (
                  <option key={f} value={f}>
                    {RECURRING_FREQUENCY_LABEL[f]}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="apple-label">Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="apple-input cursor-pointer"
              >
                {paymentMethods.map((m, idx) => (
                  <option key={`${m}-${idx}`} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {mode === 'recurring' && !editingEntry && (
          <div>
            <label className="apple-label">Payment Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="apple-input cursor-pointer"
            >
              {paymentMethods.map((m, idx) => (
                <option key={`${m}-${idx}`} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        )}

        {nextDuePreview && (
          <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] rounded-[12px] lg-well border px-3.5 py-2.5 leading-snug">
            Logs today’s payment on <strong>{formatDateDisplay(date || getTodayISO(), dateFmt)}</strong> and schedules the next due date on{' '}
            <strong>{formatDateDisplay(nextDuePreview, dateFmt)}</strong>.
          </p>
        )}

        <div>
          <label className="apple-label">Notes (Optional)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Add a short note"
            className="apple-input"
          />
        </div>

        {error && (
          <p className="text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A]">{error}</p>
        )}
      </form>
    </BottomSheet>
  );
};
