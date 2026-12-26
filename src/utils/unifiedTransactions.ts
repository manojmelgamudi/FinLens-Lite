import { AppSettings, FinanceDataset, Transaction } from '../types/finance';
import { formatDateDisplay, getTransactionDisplayTitle } from './calculations';
import { ExpenseEntry, loadExpenseEntries } from './expenseTracker';
import { getLendingModulePersonIds, isLendingModuleTransaction } from './lending';

export type UnifiedRowVisualKind =
  | 'Expense'
  | 'Recurring'
  | 'Lending'
  | 'Borrowing'
  | 'Repayment'
  | 'Income'
  | 'Interest Earned'
  | 'AgreementLending'
  | 'AgreementBorrowing'
  | 'Investment'
  | 'Debt'
  | 'Other';

export interface UnifiedTransactionRow {
  rowKey: string;
  source: 'transaction' | 'agreement' | 'repayment' | 'investment' | 'debt' | 'expense';
  visualKind: UnifiedRowVisualKind;
  dateSort: string;
  dateGroupKey: string;
  displayDate: string;
  title: string;
  subtitle: string;
  amount: number;
  currency: string;
  sign: string;
  filterType: string;
  status: string;
  personId: string;
  isLendingModule: boolean;
  rawTx?: Transaction;
  sourceId?: string;
  agreementId?: string;
  occurrenceId?: string;
  expenseEntryId?: string;
  recurringPlanId?: string;
  personName?: string;
  paymentMethod?: string;
  referenceNumber?: string;
  notes?: string;
  directionLabel?: string;
}

function toDateGroupKey(raw?: string): string {
  const value = (raw || '').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : 'undated';
}

function transactionSignAndVisual(type: string): {
  sign: string;
  visualKind: UnifiedRowVisualKind;
} {
  switch (type) {
    case 'Expense':
      return { sign: '−', visualKind: 'Expense' };
    case 'Lending':
      return { sign: '+', visualKind: 'Lending' };
    case 'Borrowing':
      return { sign: '+', visualKind: 'Borrowing' };
    case 'Repayment':
      return { sign: '−', visualKind: 'Repayment' };
    case 'Income':
      return { sign: '+', visualKind: 'Income' };
    case 'Interest Earned':
      return { sign: '+', visualKind: 'Interest Earned' };
    default:
      return { sign: '', visualKind: 'Other' };
  }
}

export function buildUnifiedTransactions(
  dataset: FinanceDataset,
  dateFmt: AppSettings['dateFormat'],
  expenseEntries?: ExpenseEntry[]
): UnifiedTransactionRow[] {
  const lendingPersonIds = getLendingModulePersonIds(dataset.people);
  const agByLegacyTxId = new Map(
    (dataset.peopleAgreements || [])
      .filter((a) => a.legacyTransactionId)
      .map((a) => [a.legacyTransactionId!, a])
  );
  const repByLegacyTxId = new Map(
    (dataset.peopleRepayments || [])
      .filter((r) => r.legacyTransactionId)
      .map((r) => [r.legacyTransactionId!, r])
  );
  const rows: UnifiedTransactionRow[] = [];

  // 1. All regular & private-lending transactions
  for (let idx = 0; idx < dataset.transactions.length; idx++) {
    const tx = dataset.transactions[idx];
    const { sign, visualKind } = transactionSignAndVisual(tx.transactionType);
    const isLending = isLendingModuleTransaction(tx, lendingPersonIds);
    const txTitle = getTransactionDisplayTitle(
      tx,
      dataset.emiPlans,
      dataset.emiSchedule,
      dataset.transactions
    );
    const dirLabel =
      tx.transactionType === 'Lending' || tx.transactionType === 'Borrowing'
        ? tx.transactionType
        : '';
    const subtitleParts = [tx.personName || '', dirLabel].filter(Boolean);

    const linkedAg = agByLegacyTxId.get(tx.id);
    const linkedRep = repByLegacyTxId.get(tx.id);

    rows.push({
      rowKey: `tx-${tx.id || idx}-${idx}`,
      source: 'transaction',
      visualKind,
      dateSort: tx.date || tx.createdAt || '',
      dateGroupKey: toDateGroupKey(tx.date),
      displayDate: tx.date ? formatDateDisplay(tx.date, dateFmt) : 'Opening',
      title: txTitle,
      subtitle: subtitleParts.join(' · '),
      amount: tx.amount,
      currency: tx.currency,
      sign,
      filterType: tx.transactionType,
      status: tx.status,
      personId: tx.personId || '',
      isLendingModule: isLending,
      rawTx: tx,
      sourceId: tx.id,
      agreementId: linkedAg?.id || linkedRep?.agreementId,
      occurrenceId: linkedRep?.installmentId || linkedRep?.interestOccurrenceId,
      personName: tx.personName || linkedAg?.personName || linkedRep?.personName || '',
      paymentMethod: tx.paymentMethod || linkedRep?.paymentMethod || '',
      referenceNumber: tx.referenceNumber || linkedRep?.referenceNumber || '',
      notes: tx.notes || linkedAg?.notes || linkedRep?.notes || '',
      directionLabel: tx.transactionType,
    });
  }

  // 2. People Agreements (skip ones already represented by a legacy transaction row)
  for (let idx = 0; idx < (dataset.peopleAgreements || []).length; idx++) {
    const ag = dataset.peopleAgreements![idx];
    if (
      ag.legacyTransactionId &&
      dataset.transactions.some((t) => t.id === ag.legacyTransactionId)
    ) {
      continue;
    }
    const isLend = ag.direction === 'Lending';
    rows.push({
      rowKey: `ag-${ag.id || idx}-${idx}`,
      source: 'agreement',
      visualKind: isLend ? 'AgreementLending' : 'AgreementBorrowing',
      dateSort: ag.transactionDate || ag.createdAt || '',
      dateGroupKey: toDateGroupKey(ag.transactionDate),
      displayDate: ag.transactionDate
        ? formatDateDisplay(ag.transactionDate, dateFmt)
        : 'Opening',
      title: ag.title,
      subtitle: [ag.personName, ag.direction].filter(Boolean).join(' · '),
      amount: ag.principalAmount,
      currency: ag.currency,
      sign: isLend ? '+' : '',
      filterType: ag.direction,
      status: ag.status === 'Completed' ? 'Active' : ag.status,
      personId: ag.personId,
      isLendingModule: false,
      sourceId: ag.id,
      agreementId: ag.id,
      personName: ag.personName,
      notes: ag.notes || '',
      directionLabel: ag.direction,
    });
  }

  // 3. People Repayments (skip ones already represented by a legacy transaction row)
  const agById = new Map((dataset.peopleAgreements || []).map((a) => [a.id, a]));
  for (let idx = 0; idx < (dataset.peopleRepayments || []).length; idx++) {
    const rep = dataset.peopleRepayments![idx];
    if (
      rep.legacyTransactionId &&
      dataset.transactions.some((t) => t.id === rep.legacyTransactionId)
    ) {
      continue;
    }
    const ag = agById.get(rep.agreementId);
    rows.push({
      rowKey: `rep-${rep.id || idx}-${idx}`,
      source: 'repayment',
      visualKind: 'Repayment',
      dateSort: rep.paymentDate || rep.createdAt || '',
      dateGroupKey: toDateGroupKey(rep.paymentDate),
      displayDate: rep.paymentDate
        ? formatDateDisplay(rep.paymentDate, dateFmt)
        : 'Opening',
      title: ag?.title || 'Repayment',
      subtitle: rep.personName || '',
      amount: rep.totalAmount,
      currency: rep.currency,
      sign: '',
      filterType: 'Repayment',
      status: 'Active',
      personId: rep.personId,
      isLendingModule: false,
      sourceId: rep.id,
      agreementId: rep.agreementId,
      occurrenceId: rep.installmentId || rep.interestOccurrenceId,
      personName: rep.personName || ag?.personName || '',
      paymentMethod: rep.paymentMethod || '',
      referenceNumber: rep.referenceNumber || '',
      notes: rep.notes || '',
      directionLabel: 'Repayment',
    });
  }

  // 4. Investments
  for (let idx = 0; idx < dataset.investments.length; idx++) {
    const inv = dataset.investments[idx];
    rows.push({
      rowKey: `inv-${inv.id || idx}-${idx}`,
      source: 'investment',
      visualKind: 'Investment',
      dateSort: inv.investmentDate || inv.createdAt || '',
      dateGroupKey: toDateGroupKey(inv.investmentDate),
      displayDate: inv.investmentDate
        ? formatDateDisplay(inv.investmentDate, dateFmt)
        : 'Opening',
      title: inv.name,
      subtitle: 'Investment',
      amount: inv.amountInvested,
      currency: inv.currency,
      sign: '',
      filterType: 'Investment',
      status: inv.status === 'Exited' ? 'Active' : inv.status,
      personId: '',
      isLendingModule: false,
      sourceId: inv.id,
      notes: inv.notes || '',
      directionLabel: 'Investment',
    });
  }

  // 5. Debts
  for (let idx = 0; idx < dataset.debts.length; idx++) {
    const d = dataset.debts[idx];
    rows.push({
      rowKey: `debt-${d.id || idx}-${idx}`,
      source: 'debt',
      visualKind: 'Debt',
      dateSort: d.date || d.createdAt || '',
      dateGroupKey: toDateGroupKey(d.date),
      displayDate: d.date ? formatDateDisplay(d.date, dateFmt) : 'Opening',
      title: d.description || d.creditor,
      subtitle: d.description ? `${d.creditor} · Debt` : 'Debt',
      amount: d.amount,
      currency: d.currency,
      sign: '',
      filterType: 'Debt',
      status: d.status === 'Settled' ? 'Active' : d.status,
      personId: '',
      isLendingModule: false,
      sourceId: d.id,
      personName: d.creditor || '',
      notes: d.notes || '',
      directionLabel: 'Debt',
    });
  }

  // 6. Independent Daily Expense Tracker entries (Expenses, Personal Income, Recurring)
  const dailyEntries = expenseEntries ?? loadExpenseEntries();
  for (let idx = 0; idx < dailyEntries.length; idx++) {
    const entry = dailyEntries[idx];
    const visualKind: UnifiedRowVisualKind =
      entry.type === 'income'
        ? 'Income'
        : entry.type === 'recurring'
        ? 'Recurring'
        : 'Expense';
    const filterType =
      entry.type === 'income'
        ? 'Income'
        : entry.type === 'recurring'
        ? 'Recurring'
        : 'Expense';
    const typeLabel =
      entry.type === 'income'
        ? 'Personal Income'
        : entry.type === 'recurring'
        ? 'Recurring'
        : 'Daily Expense';

    rows.push({
      rowKey: `exp-${entry.id || idx}-${idx}`,
      source: 'expense',
      visualKind,
      dateSort: entry.date || entry.createdAt || '',
      dateGroupKey: toDateGroupKey(entry.date),
      displayDate: entry.date ? formatDateDisplay(entry.date, dateFmt) : 'Opening',
      title: entry.title,
      subtitle: [typeLabel, entry.paymentMethod].filter(Boolean).join(' · '),
      amount: entry.amount,
      currency: entry.currency,
      sign: entry.type === 'income' ? '+' : '−',
      filterType,
      status: 'Active',
      personId: '',
      isLendingModule: false,
      sourceId: entry.id,
      expenseEntryId: entry.id,
      recurringPlanId: entry.recurringPlanId,
      paymentMethod: entry.paymentMethod || '',
      notes: entry.notes || '',
      directionLabel: typeLabel,
    });
  }

  return rows.sort((a, b) => (b.dateSort || '').localeCompare(a.dateSort || ''));
}
