import {
  CurrencyCode,
  EMICalculationMethod,
  EMIInstallment,
  EMIInstallmentStatus,
  EMIPlan,
  EMIPlanCategory,
  FinanceDataset,
  Transaction,
} from '../types/finance';

export function roundCurrency(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month1To12: number): number {
  if (month1To12 === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month1To12)) return 30;
  return 31;
}

export function formatISODateParts(year: number, month1To12: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month1To12).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Pure calendar-safe monthly due date generator.
 * Installment #1 (monthOffset = 0) lands on firstDueDateISO.
 * Subsequent installments (monthOffset >= 1) advance month-by-month and clamp dueDay
 * to the target month's length (handling month-end 29/30/31 and leap years cleanly).
 */
export function addMonthsWithDueDay(
  firstDueDateISO: string,
  monthOffset: number,
  dueDay?: number
): string {
  const clean = (firstDueDateISO || getTodayISO()).slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return getTodayISO();
  }
  const [baseYear, baseMonth, baseDay] = parts;
  if (monthOffset === 0) {
    const safeFirstDay = Math.min(Math.max(1, baseDay), daysInMonth(baseYear, baseMonth));
    return formatISODateParts(baseYear, baseMonth, safeFirstDay);
  }

  const zeroBasedMonth = baseMonth - 1 + monthOffset;
  const targetYear = baseYear + Math.floor(zeroBasedMonth / 12);
  const targetMonth = ((zeroBasedMonth % 12) + 12) % 12 + 1;
  const desiredDay = dueDay && dueDay >= 1 && dueDay <= 31 ? Math.floor(dueDay) : baseDay;
  const clampedDay = Math.min(desiredDay, daysInMonth(targetYear, targetMonth));
  return formatISODateParts(targetYear, targetMonth, clampedDay);
}

/**
 * Computes Custom EMI installment status:
 * Upcoming | Pending | Partial | Paid | Overdue
 */
export function computeInstallmentStatus(
  installment: Pick<EMIInstallment, 'scheduledAmount' | 'paidAmount' | 'dueDate' | 'status'>,
  todayISO: string = getTodayISO()
): EMIInstallmentStatus {
  if (installment.status === 'Skipped' || installment.status === 'Rescheduled') {
    return installment.status;
  }
  const scheduled = roundCurrency(Number(installment.scheduledAmount) || 0);
  const paid = roundCurrency(Number(installment.paidAmount) || 0);
  const remaining = Math.max(0, roundCurrency(scheduled - paid));

  if (remaining <= 0.01) {
    return 'Paid';
  }
  const due = (installment.dueDate || '').slice(0, 10);
  if (due && due < todayISO) {
    return 'Overdue';
  }
  if (paid > 0.005 && remaining > 0.01) {
    return 'Partial';
  }
  if (due && due.slice(0, 7) <= todayISO.slice(0, 7)) {
    return 'Pending';
  }
  return 'Upcoming';
}

export interface CustomEMICalculationInput {
  purchaseAmount: number;
  calculationMethod: EMICalculationMethod;
  installmentCount?: number;
  monthlyInstallmentAmount?: number;
}

export interface CustomEMICalculationResult {
  purchaseAmount: number;
  calculationMethod: EMICalculationMethod;
  numberOfInstallments: number;
  monthlyInstallmentAmount: number;
  finalInstallmentAmount: number;
  installmentAmounts: number[];
  hasUnevenFinal: boolean;
}

/**
 * Strict Zero-Interest Custom EMI Calculation Engine.
 * Supports ONLY:
 * 1. fixed_count: user gives purchaseAmount + installmentCount
 * 2. fixed_monthly: user gives purchaseAmount + preferred monthlyInstallmentAmount
 * Never applies annual interest rates, reducing balance, flat interest, or processing fees.
 */
export function calculateCustomEMI(input: CustomEMICalculationInput): CustomEMICalculationResult {
  const purchaseAmount = roundCurrency(Number(input.purchaseAmount) || 0);
  if (!Number.isFinite(purchaseAmount) || purchaseAmount <= 0) {
    throw new Error('Purchase amount must be greater than zero.');
  }

  if (input.calculationMethod === 'fixed_monthly') {
    const rawMonthly = roundCurrency(Number(input.monthlyInstallmentAmount) || 0);
    if (!Number.isFinite(rawMonthly) || rawMonthly <= 0) {
      throw new Error('Monthly installment amount must be greater than zero.');
    }

    if (rawMonthly >= purchaseAmount) {
      return {
        purchaseAmount,
        calculationMethod: 'fixed_monthly',
        numberOfInstallments: 1,
        monthlyInstallmentAmount: purchaseAmount,
        finalInstallmentAmount: purchaseAmount,
        installmentAmounts: [purchaseAmount],
        hasUnevenFinal: false,
      };
    }

    const count = Math.max(1, Math.min(240, Math.ceil((purchaseAmount - 1e-6) / rawMonthly)));
    const installmentAmounts: number[] = [];
    let running = 0;

    for (let i = 0; i < count; i++) {
      if (i === count - 1) {
        const finalAmt = Math.max(0.01, roundCurrency(purchaseAmount - running));
        installmentAmounts.push(finalAmt);
      } else {
        installmentAmounts.push(rawMonthly);
        running = roundCurrency(running + rawMonthly);
      }
    }

    const finalInstallmentAmount = installmentAmounts[installmentAmounts.length - 1];
    return {
      purchaseAmount,
      calculationMethod: 'fixed_monthly',
      numberOfInstallments: count,
      monthlyInstallmentAmount: rawMonthly,
      finalInstallmentAmount,
      installmentAmounts,
      hasUnevenFinal: Math.abs(finalInstallmentAmount - rawMonthly) > 0.01,
    };
  }

  // Method 1: fixed_count
  const count = Math.max(1, Math.min(240, Math.floor(Number(input.installmentCount) || 1)));
  let baseMonthly = roundCurrency(purchaseAmount / count);
  if (count > 1 && roundCurrency(baseMonthly * (count - 1)) >= purchaseAmount) {
    baseMonthly = Math.floor((purchaseAmount / count) * 100) / 100;
  }

  const installmentAmounts: number[] = [];
  let running = 0;
  for (let i = 0; i < count; i++) {
    if (i === count - 1) {
      const finalAmt = Math.max(0, roundCurrency(purchaseAmount - running));
      installmentAmounts.push(finalAmt);
    } else {
      installmentAmounts.push(baseMonthly);
      running = roundCurrency(running + baseMonthly);
    }
  }

  const finalInstallmentAmount = installmentAmounts[installmentAmounts.length - 1];
  return {
    purchaseAmount,
    calculationMethod: 'fixed_count',
    numberOfInstallments: count,
    monthlyInstallmentAmount: baseMonthly,
    finalInstallmentAmount,
    installmentAmounts,
    hasUnevenFinal: Math.abs(finalInstallmentAmount - baseMonthly) > 0.01,
  };
}

export interface GenerateCustomScheduleInput {
  id: string;
  personId: string;
  personName: string;
  planName: string;
  purchaseAmount: number;
  calculationMethod: EMICalculationMethod;
  installmentCount?: number;
  monthlyInstallmentAmount?: number;
  currency: CurrencyCode;
  firstDueDate: string;
  dueDay?: number;
}

export function generateCustomEMISchedule(
  input: GenerateCustomScheduleInput,
  todayISO: string = getTodayISO()
): { planMeta: CustomEMICalculationResult; installments: EMIInstallment[] } {
  const calc = calculateCustomEMI({
    purchaseAmount: input.purchaseAmount,
    calculationMethod: input.calculationMethod,
    installmentCount: input.installmentCount,
    monthlyInstallmentAmount: input.monthlyInstallmentAmount,
  });

  const now = new Date().toISOString();
  const cleanFirstDue = (input.firstDueDate || todayISO).slice(0, 10);
  const derivedDueDay =
    input.dueDay && input.dueDay >= 1 && input.dueDay <= 31
      ? Math.floor(input.dueDay)
      : Number(cleanFirstDue.slice(8, 10)) || 1;

  const installments: EMIInstallment[] = calc.installmentAmounts.map((amt, idx) => {
    const dueDate = addMonthsWithDueDay(cleanFirstDue, idx, derivedDueDay);
    const status = computeInstallmentStatus(
      {
        scheduledAmount: amt,
        paidAmount: 0,
        dueDate,
        status: 'Upcoming',
      },
      todayISO
    );

    return {
      id: `${input.id}-I${String(idx + 1).padStart(2, '0')}`,
      emiPlanId: input.id,
      personId: input.personId,
      personName: input.personName,
      installmentNumber: idx + 1,
      dueDate,
      scheduledAmount: amt,
      paidAmount: 0,
      remainingAmount: amt,
      currency: input.currency || 'INR',
      status,
      linkedTransactionIds: [],
      paidDate: '',
      paymentMethod: '',
      referenceNumber: '',
      notes: '',
      customFields: {},
      createdAt: now,
      updatedAt: now,
    };
  });

  return { planMeta: calc, installments };
}

export interface EMIOverviewMetrics {
  activeEmiCount: number;
  totalMonthlyCommitments: number;
  originalPurchaseAmount: number;
  totalPaid: number;
  remainingBalance: number;
  nextDueDate: string | null;
  overdueCount: number;
}

export function computeEMIOverviewMetrics(
  emiPlans: EMIPlan[],
  emiSchedule: EMIInstallment[],
  displayCurrency: CurrencyCode,
  convertFn: (amount: number, from: CurrencyCode, to: CurrencyCode) => number,
  todayISO: string = getTodayISO()
): EMIOverviewMetrics {
  const nonCancelledPlans = emiPlans.filter((p) => p.status !== 'Cancelled');
  const activePlans = nonCancelledPlans.filter((p) => p.status === 'Active');
  const nonCancelledPlanIds = new Set(nonCancelledPlans.map((p) => p.id));
  const activePlanIds = new Set(activePlans.map((p) => p.id));

  let originalPurchaseAmount = 0;
  let totalMonthlyCommitments = 0;
  for (const plan of nonCancelledPlans) {
    originalPurchaseAmount += convertFn(plan.totalPrincipal, plan.currency, displayCurrency);
    if (plan.status === 'Active') {
      totalMonthlyCommitments += convertFn(plan.installmentAmount, plan.currency, displayCurrency);
    }
  }

  let totalPaid = 0;
  let remainingBalance = 0;
  let overdueCount = 0;
  const upcomingUnpaidDates: string[] = [];

  for (const rawInst of emiSchedule) {
    if (!nonCancelledPlanIds.has(rawInst.emiPlanId)) continue;
    const status = computeInstallmentStatus(rawInst, todayISO);
    const paidConv = convertFn(rawInst.paidAmount, rawInst.currency, displayCurrency);
    const rem = Math.max(0, roundCurrency(rawInst.scheduledAmount - rawInst.paidAmount));
    const remConv = convertFn(rem, rawInst.currency, displayCurrency);

    totalPaid += paidConv;
    if (status !== 'Skipped') {
      remainingBalance += remConv;
    }
    if (status === 'Overdue') {
      overdueCount++;
    }
    if (activePlanIds.has(rawInst.emiPlanId) && rem > 0.01 && status !== 'Skipped' && rawInst.dueDate) {
      upcomingUnpaidDates.push(rawInst.dueDate);
    }
  }

  upcomingUnpaidDates.sort((a, b) => a.localeCompare(b));

  return {
    activeEmiCount: activePlans.length,
    totalMonthlyCommitments: roundCurrency(totalMonthlyCommitments),
    originalPurchaseAmount: roundCurrency(originalPurchaseAmount),
    totalPaid: roundCurrency(totalPaid),
    remainingBalance: roundCurrency(remainingBalance),
    nextDueDate: upcomingUnpaidDates[0] || null,
    overdueCount,
  };
}

/**
 * True when a transaction represents the original financed Expense purchase agreement
 * (which is repaid across EMI installments rather than paid upfront in cash).
 * Used to avoid double-counting purchase + installment payments in expense totals.
 */
export function isFinancedEMIPurchaseTransaction(tx: Transaction): boolean {
  return (
    tx.transactionType === 'Expense' &&
    tx.transactionMode === 'EMI' &&
    Boolean(tx.emiPlanId) &&
    !tx.emiInstallmentId
  );
}

export function isEMIInstallmentExpenseTransaction(tx: Transaction): boolean {
  return tx.transactionType === 'Expense' && Boolean(tx.emiInstallmentId);
}

export interface ExpenseTotalsSummary {
  actualExpenseOutflow: number; // One-time Expenses + actual paid EMI Installments (NO double counting)
  oneTimeExpenses: number;
  emiInstallmentsPaid: number;
  financedPurchasesExcluded: number;
}

export function computeExpenseSummary(
  transactions: Transaction[],
  displayCurrency: CurrencyCode,
  convertFn: (amount: number, from: CurrencyCode, to: CurrencyCode) => number
): ExpenseTotalsSummary {
  let oneTimeExpenses = 0;
  let emiInstallmentsPaid = 0;
  let financedPurchasesExcluded = 0;

  for (const tx of transactions) {
    if (tx.status !== 'Active' || tx.transactionType !== 'Expense') continue;
    const amt = convertFn(tx.amount, tx.currency, displayCurrency);
    if (isFinancedEMIPurchaseTransaction(tx)) {
      financedPurchasesExcluded += amt;
    } else if (isEMIInstallmentExpenseTransaction(tx)) {
      emiInstallmentsPaid += amt;
    } else {
      oneTimeExpenses += amt;
    }
  }

  return {
    actualExpenseOutflow: roundCurrency(oneTimeExpenses + emiInstallmentsPaid),
    oneTimeExpenses: roundCurrency(oneTimeExpenses),
    emiInstallmentsPaid: roundCurrency(emiInstallmentsPaid),
    financedPurchasesExcluded: roundCurrency(financedPurchasesExcluded),
  };
}

function nextSequenceId(items: { id: string }[], prefix: string, padLen = 3): string {
  let max = 0;
  for (const item of items) {
    if (item.id && item.id.startsWith(prefix)) {
      const n = parseInt(item.id.slice(prefix.length).replace(/\D/g, ''), 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `${prefix}${String(max + 1).padStart(padLen, '0')}`;
}

/**
 * Pure optimistic local state updater so offline creation & payment tracking
 * immediately update UI state, installment statuses, and duplicate guards,
 * and stay idempotent on operationId.
 */
export function applyOptimisticFinanceAction(
  dataset: FinanceDataset,
  action: string,
  payload: Record<string, unknown>,
  operationId: string,
  todayISO: string = getTodayISO()
): FinanceDataset {
  if (operationId && dataset.activityLog.some((l) => l.operationId === operationId)) {
    return dataset;
  }

  const now = new Date().toISOString();
  const next: FinanceDataset = {
    ...dataset,
    people: [...dataset.people],
    transactions: [...dataset.transactions],
    emiPlans: [...dataset.emiPlans],
    emiSchedule: [...dataset.emiSchedule],
    activityLog: [...dataset.activityLog],
  };

  const logEntry = (entityType: string, entityId: string, act: string, summary: string) => {
    next.activityLog.unshift({
      id: nextSequenceId(next.activityLog, 'LOG', 4),
      operationId,
      timestamp: now,
      actor: 'Owner (Offline)',
      entityType,
      entityId,
      action: act,
      summary,
    });
  };

  if (action === 'addTransaction') {
    const personId = String(payload.personId || '').trim();
    const person = next.people.find((p) => p.id === personId);
    const id = nextSequenceId(next.transactions, 'T', 3);
    const amount = roundCurrency(Number(payload.amount) || 0);
    const currency = String(payload.currency || person?.defaultCurrency || 'INR');
    const tx: Transaction = {
      id,
      date: String(payload.date || todayISO),
      personId,
      personName: person?.name || String(payload.personName || 'Personal Expense'),
      transactionType: (payload.transactionType as Transaction['transactionType']) || 'Expense',
      transactionMode: (payload.transactionMode as Transaction['transactionMode']) || 'One-time',
      description: String(payload.description || '').trim(),
      amount,
      currency,
      inrEquivalent: null,
      category: String(payload.category || 'Other'),
      paymentMethod: String(payload.paymentMethod || ''),
      referenceNumber: String(payload.referenceNumber || ''),
      notes: String(payload.notes || ''),
      reducesPrincipal: Boolean(payload.reducesPrincipal),
      status: 'Active',
      customFields: (payload.customFields as Record<string, string | number | boolean>) || {},
      createdAt: now,
      updatedAt: now,
    };
    next.transactions.push(tx);
    logEntry('Transaction', id, 'CREATE', `${tx.transactionType} ${amount} ${currency}`);
    return next;
  }

  if (action === 'updateTransaction') {
    const id = String(payload.id || '').trim();
    next.transactions = next.transactions.map((t) =>
      t.id === id
        ? {
            ...t,
            date: String(payload.date ?? t.date),
            transactionType: (payload.transactionType as Transaction['transactionType']) || t.transactionType,
            description: String(payload.description ?? t.description),
            amount: roundCurrency(Number(payload.amount ?? t.amount)),
            currency: String(payload.currency ?? t.currency),
            category: String(payload.category ?? t.category),
            paymentMethod: String(payload.paymentMethod ?? t.paymentMethod),
            referenceNumber: String(payload.referenceNumber ?? t.referenceNumber),
            notes: String(payload.notes ?? t.notes),
            reducesPrincipal: Boolean(payload.reducesPrincipal ?? t.reducesPrincipal),
            updatedAt: now,
          }
        : t
    );
    logEntry('Transaction', id, 'UPDATE', `Updated ${id}`);
    return next;
  }

  if (action === 'reverseTransaction' || action === 'archiveTransaction') {
    const id = String(payload.id || '').trim();
    const targetStatus = action === 'reverseTransaction' ? 'Reversed' : 'Archived';
    next.transactions = next.transactions.map((t) =>
      t.id === id ? { ...t, status: targetStatus, updatedAt: now } : t
    );
    logEntry('Transaction', id, action.toUpperCase(), `${targetStatus} ${id}`);
    return next;
  }

  if (action === 'createEMIPlan' || action === 'createCustomEMIExpense') {
    const personId = String(payload.personId || '').trim();
    const person = next.people.find((p) => p.id === personId);
    const personName = person?.name || String(payload.personName || 'Personal Expense');
    const planId = nextSequenceId(next.emiPlans, 'EMI', 3);
    const purchaseAmount = roundCurrency(Number(payload.totalPrincipal ?? payload.purchaseAmount) || 0);
    const currency = String(payload.currency || person?.defaultCurrency || 'INR');
    const method: EMICalculationMethod =
      payload.calculationMethod === 'fixed_monthly' ? 'fixed_monthly' : 'fixed_count';
    const firstDueDate = String(payload.firstDueDate || payload.startDate || todayISO).slice(0, 10);
    const dueDay = Number(payload.dueDay || Number(firstDueDate.slice(8, 10)) || 1);
    const planName = String(payload.planName || payload.description || 'Custom EMI').trim();

    const { planMeta, installments } = generateCustomEMISchedule(
      {
        id: planId,
        personId,
        personName,
        planName,
        purchaseAmount,
        calculationMethod: method,
        installmentCount: Number(payload.numberOfInstallments) || undefined,
        monthlyInstallmentAmount: Number(payload.installmentAmount) || undefined,
        currency,
        firstDueDate,
        dueDay,
      },
      todayISO
    );

    let sourceTransactionId = String(payload.sourceTransactionId || '');
    if (action === 'createCustomEMIExpense') {
      const txId = nextSequenceId(next.transactions, 'T', 3);
      sourceTransactionId = txId;
      next.transactions.push({
        id: txId,
        date: String(payload.date || payload.startDate || todayISO).slice(0, 10),
        personId,
        personName,
        transactionType: 'Expense',
        transactionMode: 'EMI',
        description: planName,
        amount: purchaseAmount,
        currency,
        inrEquivalent: null,
        category: String(payload.category || 'EMI Purchase'),
        paymentMethod: String(payload.paymentMethod || ''),
        referenceNumber: String(payload.referenceNumber || ''),
        notes: String(payload.notes || ''),
        emiPlanId: planId,
        status: 'Active',
        customFields: (payload.customFields as Record<string, string | number | boolean>) || {},
        createdAt: now,
        updatedAt: now,
      });
    }

    const planCategory: EMIPlanCategory =
      (payload.planCategory as EMIPlanCategory) ||
      (action === 'createCustomEMIExpense' || !personId ? 'Expense' : 'Expense');

    const newPlan: EMIPlan = {
      id: planId,
      personId,
      personName,
      planName,
      planType: 'Fixed',
      calculationMethod: method,
      planCategory,
      sourceTransactionId,
      totalPrincipal: purchaseAmount,
      installmentAmount: planMeta.monthlyInstallmentAmount,
      currency,
      frequency: 'Monthly',
      startDate: String(payload.startDate || todayISO).slice(0, 10),
      firstDueDate,
      dueDay,
      numberOfInstallments: planMeta.numberOfInstallments,
      endDate: installments[installments.length - 1]?.dueDate || firstDueDate,
      status: 'Active',
      notes: String(payload.notes || ''),
      customFields: (payload.customFields as Record<string, string | number | boolean>) || {},
      createdAt: now,
      updatedAt: now,
    };

    next.emiPlans.push(newPlan);
    next.emiSchedule.push(...installments);
    logEntry('EMIPlan', planId, 'CREATE', `Created Custom EMI "${planName}"`);
    return next;
  }

  if (action === 'recordEMIPayment') {
    const allocations = (payload.allocations as { installmentId: string; appliedAmount: number }[]) || [];
    const paymentDate = String(payload.paymentDate || todayISO).slice(0, 10);
    const paymentMethod = String(payload.paymentMethod || '');
    const referenceNumber = String(payload.referenceNumber || '');
    const notes = String(payload.notes || '');
    const planId = String(payload.emiPlanId || '');
    const plan = next.emiPlans.find((p) => p.id === planId);
    const planCategory: EMIPlanCategory =
      plan?.planCategory ||
      (plan?.sourceTransactionId || !plan?.personId ? 'Expense' : 'Expense');
    const txType: Transaction['transactionType'] = planCategory === 'Lending' ? 'Repayment' : 'Expense';

    for (const alloc of allocations) {
      const idx = next.emiSchedule.findIndex((i) => i.id === alloc.installmentId);
      if (idx === -1) continue;
      const inst = next.emiSchedule[idx];
      const currentRem = Math.max(0, roundCurrency(inst.scheduledAmount - inst.paidAmount));
      if (currentRem <= 0.01) continue;
      const amt = roundCurrency(Math.min(Number(alloc.appliedAmount) || 0, currentRem));
      if (amt <= 0) continue;

      const txId = nextSequenceId(next.transactions, 'T', 3);
      next.transactions.push({
        id: txId,
        date: paymentDate,
        personId: inst.personId,
        personName: inst.personName || plan?.personName || 'Personal Expense',
        transactionType: txType,
        transactionMode: 'EMI',
        description: `${String(payload.planName || plan?.planName || 'Custom EMI')} · Installment #${inst.installmentNumber}`,
        amount: amt,
        currency: inst.currency,
        inrEquivalent: null,
        category: txType === 'Expense' ? 'EMI Payment' : 'EMI Repayment',
        paymentMethod,
        referenceNumber,
        notes,
        emiPlanId: inst.emiPlanId,
        emiInstallmentId: inst.id,
        status: 'Active',
        customFields: {},
        createdAt: now,
        updatedAt: now,
      });

      const newPaid = roundCurrency(inst.paidAmount + amt);
      const newRem = Math.max(0, roundCurrency(inst.scheduledAmount - newPaid));
      const newStatus = computeInstallmentStatus(
        {
          scheduledAmount: inst.scheduledAmount,
          paidAmount: newPaid,
          dueDate: inst.dueDate,
          status: inst.status,
        },
        todayISO
      );

      next.emiSchedule[idx] = {
        ...inst,
        paidAmount: newPaid,
        remainingAmount: newRem,
        status: newStatus,
        paidDate: paymentDate,
        paymentMethod,
        referenceNumber,
        notes: notes || inst.notes,
        linkedTransactionIds: [...inst.linkedTransactionIds, txId],
        updatedAt: now,
      };
    }

    // Mark plan completed if all installments are paid
    if (planId) {
      const planInsts = next.emiSchedule.filter((i) => i.emiPlanId === planId);
      if (planInsts.length > 0 && planInsts.every((i) => i.remainingAmount <= 0.01)) {
        next.emiPlans = next.emiPlans.map((p) =>
          p.id === planId ? { ...p, status: 'Completed', updatedAt: now } : p
        );
      }
    }

    logEntry('EMIPayment', planId, 'PAYMENT', `Recorded EMI payment on ${paymentDate}`);
    return next;
  }

  if (action === 'updateEMIPaymentDetails') {
    const txId = String(payload.transactionId || '').trim();
    const instId = String(payload.installmentId || '').trim();
    const paymentDate = payload.paymentDate ? String(payload.paymentDate).slice(0, 10) : undefined;
    const paymentMethod = payload.paymentMethod !== undefined ? String(payload.paymentMethod) : undefined;
    const referenceNumber = payload.referenceNumber !== undefined ? String(payload.referenceNumber) : undefined;
    const notes = payload.notes !== undefined ? String(payload.notes) : undefined;

    if (txId) {
      next.transactions = next.transactions.map((t) =>
        t.id === txId
          ? {
              ...t,
              date: paymentDate ?? t.date,
              paymentMethod: paymentMethod ?? t.paymentMethod,
              referenceNumber: referenceNumber ?? t.referenceNumber,
              notes: notes ?? t.notes,
              updatedAt: now,
            }
          : t
      );
    }

    if (instId) {
      next.emiSchedule = next.emiSchedule.map((i) =>
        i.id === instId
          ? {
              ...i,
              paidDate: paymentDate ?? i.paidDate,
              paymentMethod: paymentMethod ?? i.paymentMethod,
              referenceNumber: referenceNumber ?? i.referenceNumber,
              notes: notes ?? i.notes,
              updatedAt: now,
            }
          : i
      );
    }

    logEntry('EMIPayment', txId || instId, 'UPDATE', `Updated payment details`);
    return next;
  }

  if (action === 'updateInstallment') {
    const id = String(payload.id || '').trim();
    next.emiSchedule = next.emiSchedule.map((i) => {
      if (i.id !== id) return i;
      const scheduledAmount = roundCurrency(Number(payload.scheduledAmount ?? i.scheduledAmount));
      const paidAmount = roundCurrency(Number(payload.paidAmount ?? i.paidAmount));
      const dueDate = String(payload.dueDate ?? i.dueDate);
      const remainingAmount = Math.max(0, roundCurrency(scheduledAmount - paidAmount));
      const nextStatus = computeInstallmentStatus(
        {
          scheduledAmount,
          paidAmount,
          dueDate,
          status: (payload.status as EMIInstallmentStatus) || i.status,
        },
        todayISO
      );
      return {
        ...i,
        dueDate,
        scheduledAmount,
        paidAmount,
        remainingAmount,
        paidDate: payload.paidDate !== undefined ? String(payload.paidDate) : i.paidDate,
        notes: payload.notes !== undefined ? String(payload.notes) : i.notes,
        status: nextStatus,
        updatedAt: now,
      };
    });
    logEntry('EMIInstallment', id, 'UPDATE', `Updated installment ${id}`);
    return next;
  }

  if (['pauseEMIPlan', 'resumeEMIPlan', 'cancelEMIPlan', 'completeEMIPlan'].includes(action)) {
    const id = String(payload.id || '').trim();
    const statusMap: Record<string, EMIPlan['status']> = {
      pauseEMIPlan: 'Paused',
      resumeEMIPlan: 'Active',
      cancelEMIPlan: 'Cancelled',
      completeEMIPlan: 'Completed',
    };
    const nextStatus = statusMap[action] || 'Active';
    next.emiPlans = next.emiPlans.map((p) =>
      p.id === id ? { ...p, status: nextStatus, updatedAt: now } : p
    );
    logEntry('EMIPlan', id, 'STATUS', `Set ${id} to ${nextStatus}`);
    return next;
  }

  return dataset;
}
