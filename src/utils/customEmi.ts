import {
  AppSettings,
  CurrencyCode,
  CustomFieldDefinition,
  CustomFieldEntity,
  CustomFieldType,
  Debt,
  EMICalculationMethod,
  EMIInstallment,
  EMIInstallmentStatus,
  EMIPaymentRecord,
  EMIPlan,
  EMIPlanCategory,
  EMIPlanStatus,
  FinanceDataset,
  Investment,
  ListsConfig,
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
 * Resolves the first EMI installment date:
 * - If an explicit emiStartDateISO is provided, uses it.
 * - For People EMI loans (Lending or Borrowing), starts 1 month after loanStartDateISO.
 * - Otherwise defaults to loanStartDateISO.
 */
export function resolveFirstEMIDueDate(
  loanStartDateISO: string,
  emiStartDateISO?: string | null,
  isPeopleLoan = false
): string {
  const explicit = String(emiStartDateISO || '').trim().slice(0, 10);
  if (explicit) return explicit;
  const base = String(loanStartDateISO || getTodayISO()).trim().slice(0, 10);
  return isPeopleLoan ? addMonthsWithDueDay(base, 1) : base;
}

/**
 * Computes EMI installment status:
 * Upcoming | Pending | Partial | Paid | Overdue
 * Never marks an installment Paid automatically just because its dueDate passed.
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
  interestRate?: number; // Annual percentage rate (0 for zero-interest)
}

export interface CustomEMICalculationResult {
  purchaseAmount: number;
  calculationMethod: EMICalculationMethod;
  numberOfInstallments: number;
  monthlyInstallmentAmount: number;
  finalInstallmentAmount: number;
  installmentAmounts: number[];
  principalBreakdown: number[];
  interestBreakdown: number[];
  totalInterest: number;
  totalPayable: number;
  interestRate: number;
  hasUnevenFinal: boolean;
}

/**
 * Supports both zero-interest Custom EMI and reducing-balance interest-bearing People EMIs.
 * When interestRate is 0 or omitted, enforces exact zero-interest splits (fixed_count / fixed_monthly).
 */
export function calculateCustomEMI(input: CustomEMICalculationInput): CustomEMICalculationResult {
  const purchaseAmount = roundCurrency(Number(input.purchaseAmount) || 0);
  if (!Number.isFinite(purchaseAmount) || purchaseAmount <= 0) {
    throw new Error('Principal amount must be greater than zero.');
  }

  const interestRate = Math.max(0, Number(input.interestRate) || 0);
  const monthlyRate = interestRate > 0 ? interestRate / 100 / 12 : 0;

  if (monthlyRate > 0) {
    if (input.calculationMethod === 'fixed_monthly') {
      const rawMonthly = roundCurrency(Number(input.monthlyInstallmentAmount) || 0);
      if (!Number.isFinite(rawMonthly) || rawMonthly <= 0) {
        throw new Error('Monthly installment amount must be greater than zero.');
      }
      const firstMonthInterest = roundCurrency(purchaseAmount * monthlyRate);
      if (rawMonthly <= firstMonthInterest + 0.01 && purchaseAmount > rawMonthly) {
        throw new Error(
          `Monthly installment (${rawMonthly}) must exceed first-month interest (${firstMonthInterest}).`
        );
      }

      const installmentAmounts: number[] = [];
      const principalBreakdown: number[] = [];
      const interestBreakdown: number[] = [];
      let balance = purchaseAmount;
      let totalInterest = 0;

      for (let i = 0; i < 240 && balance > 0.01; i++) {
        const interest = roundCurrency(balance * monthlyRate);
        if (balance + interest <= rawMonthly + 0.01) {
          const prin = roundCurrency(balance);
          const amt = roundCurrency(prin + interest);
          installmentAmounts.push(amt);
          principalBreakdown.push(prin);
          interestBreakdown.push(interest);
          totalInterest = roundCurrency(totalInterest + interest);
          balance = 0;
        } else {
          const prin = roundCurrency(rawMonthly - interest);
          installmentAmounts.push(rawMonthly);
          principalBreakdown.push(prin);
          interestBreakdown.push(interest);
          totalInterest = roundCurrency(totalInterest + interest);
          balance = roundCurrency(Math.max(0, balance - prin));
        }
      }

      const finalInstallmentAmount = installmentAmounts[installmentAmounts.length - 1] || rawMonthly;
      return {
        purchaseAmount,
        calculationMethod: 'fixed_monthly',
        numberOfInstallments: installmentAmounts.length,
        monthlyInstallmentAmount: installmentAmounts.length === 1 ? finalInstallmentAmount : rawMonthly,
        finalInstallmentAmount,
        installmentAmounts,
        principalBreakdown,
        interestBreakdown,
        totalInterest,
        totalPayable: roundCurrency(purchaseAmount + totalInterest),
        interestRate,
        hasUnevenFinal: Math.abs(finalInstallmentAmount - rawMonthly) > 0.01,
      };
    }

    // Interest-bearing fixed_count (standard reducing-balance EMI formula)
    const count = Math.max(1, Math.min(240, Math.floor(Number(input.installmentCount) || 1)));
    const factor = Math.pow(1 + monthlyRate, count);
    const emiRaw = (purchaseAmount * monthlyRate * factor) / (factor - 1);
    const baseMonthly = roundCurrency(emiRaw);

    const installmentAmounts: number[] = [];
    const principalBreakdown: number[] = [];
    const interestBreakdown: number[] = [];
    let balance = purchaseAmount;
    let totalInterest = 0;

    for (let i = 0; i < count; i++) {
      const interest = roundCurrency(balance * monthlyRate);
      if (i === count - 1) {
        const prin = roundCurrency(balance);
        const amt = roundCurrency(prin + interest);
        installmentAmounts.push(amt);
        principalBreakdown.push(prin);
        interestBreakdown.push(interest);
        totalInterest = roundCurrency(totalInterest + interest);
        balance = 0;
      } else {
        const prin = roundCurrency(Math.min(balance, Math.max(0, baseMonthly - interest)));
        const amt = roundCurrency(prin + interest);
        installmentAmounts.push(amt);
        principalBreakdown.push(prin);
        interestBreakdown.push(interest);
        totalInterest = roundCurrency(totalInterest + interest);
        balance = roundCurrency(Math.max(0, balance - prin));
      }
    }

    const finalInstallmentAmount = installmentAmounts[installmentAmounts.length - 1] || baseMonthly;
    return {
      purchaseAmount,
      calculationMethod: 'fixed_count',
      numberOfInstallments: count,
      monthlyInstallmentAmount: baseMonthly,
      finalInstallmentAmount,
      installmentAmounts,
      principalBreakdown,
      interestBreakdown,
      totalInterest,
      totalPayable: roundCurrency(purchaseAmount + totalInterest),
      interestRate,
      hasUnevenFinal: Math.abs(finalInstallmentAmount - baseMonthly) > 0.02,
    };
  }

  // Strict Zero-Interest Calculation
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
        principalBreakdown: [purchaseAmount],
        interestBreakdown: [0],
        totalInterest: 0,
        totalPayable: purchaseAmount,
        interestRate: 0,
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
      principalBreakdown: [...installmentAmounts],
      interestBreakdown: installmentAmounts.map(() => 0),
      totalInterest: 0,
      totalPayable: purchaseAmount,
      interestRate: 0,
      hasUnevenFinal: Math.abs(finalInstallmentAmount - rawMonthly) > 0.01,
    };
  }

  // Zero-interest fixed_count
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
    principalBreakdown: [...installmentAmounts],
    interestBreakdown: installmentAmounts.map(() => 0),
    totalInterest: 0,
    totalPayable: purchaseAmount,
    interestRate: 0,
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
  interestRate?: number;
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
    interestRate: input.interestRate,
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
      monthIndex: idx,
      dueDate,
      scheduledAmount: amt,
      principalComponent: calc.principalBreakdown[idx] ?? amt,
      interestComponent: calc.interestBreakdown[idx] ?? 0,
      paidAmount: 0,
      paidPrincipal: 0,
      paidInterest: 0,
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

/**
 * Hydrates structured EMIPlan fields (interestRate, paymentHistory) persisted inside customFields.
 */
export function hydrateEMIPlan(plan: EMIPlan): EMIPlan {
  const cf = plan.customFields || {};
  let paymentHistory: EMIPaymentRecord[] = Array.isArray(plan.paymentHistory)
    ? plan.paymentHistory
    : [];

  if (paymentHistory.length === 0 && typeof cf.paymentHistoryJson === 'string' && cf.paymentHistoryJson) {
    try {
      const parsed = JSON.parse(cf.paymentHistoryJson);
      if (Array.isArray(parsed)) {
        paymentHistory = parsed;
      }
    } catch {
      // ignore malformed JSON
    }
  }

  const interestRate =
    plan.interestRate !== undefined && Number.isFinite(Number(plan.interestRate))
      ? Math.max(0, Number(plan.interestRate))
      : cf.interestRate !== undefined && Number.isFinite(Number(cf.interestRate))
      ? Math.max(0, Number(cf.interestRate))
      : 0;

  return {
    ...plan,
    interestRate,
    paymentHistory: paymentHistory.map((p) => ({
      ...p,
      amount: roundCurrency(Number(p.amount) || 0),
      monthIndex:
        p.monthIndex === null || p.monthIndex === undefined || p.monthIndex === ('' as unknown as number)
          ? null
          : Number(p.monthIndex),
      principalComponent:
        p.principalComponent !== undefined ? roundCurrency(Number(p.principalComponent) || 0) : undefined,
      interestComponent:
        p.interestComponent !== undefined ? roundCurrency(Number(p.interestComponent) || 0) : undefined,
    })),
  };
}

export interface DynamicPlanState {
  plan: EMIPlan;
  schedule: EMIInstallment[];
  paymentHistory: EMIPaymentRecord[];
  originalPrincipal: number;
  monthlyInstallment: number;
  interestRate: number;
  loanStartDate: string;
  emiStartDate: string;
  nextDueDate: string | null;
  totalAmountPaid: number;
  principalRepaid: number;
  interestPaid: number;
  outstandingPrincipal: number;
  remainingBalance: number;
  completedInstallmentCount: number;
  remainingInstallments: number;
  totalInstallments: number;
  progressPct: number;
  emiStatus: EMIPlanStatus;
}

/**
 * Computes an EMI plan's dynamic schedule, balances, principal/interest components,
 * and status from the EMI agreement and its payment history (without pre-creating transactions).
 */
export function computeDynamicPlanState(
  rawPlan: EMIPlan,
  storedSchedule: EMIInstallment[] = [],
  transactions: Transaction[] = [],
  todayISO: string = getTodayISO()
): DynamicPlanState {
  const plan = hydrateEMIPlan(rawPlan);
  const storedForPlan = storedSchedule
    .filter((i) => i.emiPlanId === plan.id)
    .sort((a, b) => a.installmentNumber - b.installmentNumber);

  const interestRate = Math.max(0, Number(plan.interestRate) || 0);
  const monthlyRate = interestRate > 0 ? interestRate / 100 / 12 : 0;

  const sumStoredScheduled = roundCurrency(
    storedForPlan.reduce((acc, s) => acc + (Number(s.scheduledAmount) || 0), 0)
  );
  const linkedSourceTx = transactions.find(
    (t) =>
      t.id === plan.sourceTransactionId ||
      (t.emiPlanId === plan.id && !t.emiInstallmentId && t.status !== 'Archived')
  );
  const effectivePrincipal = roundCurrency(
    Math.max(
      0,
      Number(plan.totalPrincipal) ||
        sumStoredScheduled ||
        Number(linkedSourceTx?.amount) ||
        (Number(plan.installmentAmount) || 0) * Math.max(1, Number(plan.numberOfInstallments) || 0)
    )
  );

  let calc: CustomEMICalculationResult | null = null;
  if (effectivePrincipal > 0) {
    try {
      const rawMethod = plan.calculationMethod || 'fixed_count';
      const safeMethod: EMICalculationMethod =
        rawMethod === 'fixed_monthly' && (Number(plan.installmentAmount) || 0) > 0
          ? 'fixed_monthly'
          : 'fixed_count';
      calc = calculateCustomEMI({
        purchaseAmount: effectivePrincipal,
        calculationMethod: safeMethod,
        installmentCount: Math.max(1, Number(plan.numberOfInstallments) || storedForPlan.length || 1),
        monthlyInstallmentAmount: Number(plan.installmentAmount) || 0,
        interestRate,
      });
    } catch {
      calc = null;
    }
  }

  const cleanFirstDue = (plan.firstDueDate || plan.startDate || todayISO).slice(0, 10);
  const dueDay = plan.dueDay || Number(cleanFirstDue.slice(8, 10)) || 1;
  const totalSlots = Math.max(storedForPlan.length, calc?.installmentAmounts.length || 0);

  // Build baseline slots preserving any manual due-date or scheduled-amount overrides
  const baseSlots: EMIInstallment[] = Array.from({ length: totalSlots }, (_, idx) => {
    const existing = storedForPlan.find((s) => s.installmentNumber === idx + 1) || storedForPlan[idx];
    const baseScheduled =
      existing?.scheduledAmount ?? calc?.installmentAmounts[idx] ?? (Number(plan.installmentAmount) || 0);
    const baseInterest = existing?.interestComponent ?? calc?.interestBreakdown[idx] ?? 0;
    const basePrincipal =
      existing?.principalComponent ?? roundCurrency(Math.max(0, baseScheduled - baseInterest));
    const dueDate = existing?.dueDate || addMonthsWithDueDay(cleanFirstDue, idx, dueDay);

    return {
      id: existing?.id || `${plan.id}-I${String(idx + 1).padStart(2, '0')}`,
      emiPlanId: plan.id,
      personId: plan.personId,
      personName: plan.personName,
      installmentNumber: idx + 1,
      monthIndex: existing?.monthIndex ?? idx,
      dueDate,
      scheduledAmount: roundCurrency(baseScheduled),
      principalComponent: roundCurrency(basePrincipal),
      interestComponent: roundCurrency(baseInterest),
      paidAmount: 0,
      paidPrincipal: 0,
      paidInterest: 0,
      remainingAmount: roundCurrency(baseScheduled),
      currency: plan.currency,
      status: existing?.status || 'Upcoming',
      linkedTransactionIds: existing?.linkedTransactionIds || [],
      paidDate: existing?.paidDate || '',
      paymentMethod: existing?.paymentMethod || '',
      referenceNumber: existing?.referenceNumber || '',
      notes: existing?.notes || '',
      customFields: existing?.customFields || {},
      createdAt: existing?.createdAt || plan.createdAt,
      updatedAt: existing?.updatedAt || plan.updatedAt,
    };
  });

  // Derive payment history (if legacy plan has paidAmount on stored rows without paymentHistory entries, synthesize fallback)
  let paymentHistory: EMIPaymentRecord[] = [...(plan.paymentHistory || [])];
  if (paymentHistory.length === 0 && storedForPlan.some((s) => s.paidAmount > 0)) {
    paymentHistory = storedForPlan
      .filter((s) => s.paidAmount > 0)
      .map((s, idx) => ({
        id: s.linkedTransactionIds?.[0] || `${s.id}-PAY-${idx + 1}`,
        transactionId: s.linkedTransactionIds?.[0],
        amount: roundCurrency(s.paidAmount),
        principalComponent: roundCurrency(s.paidAmount),
        interestComponent: 0,
        date: s.paidDate || s.dueDate,
        note: s.notes || `Installment #${s.installmentNumber}`,
        monthIndex: (s.installmentNumber || idx + 1) - 1,
        paymentMethod: s.paymentMethod,
        referenceNumber: s.referenceNumber,
      }));
  }

  // Group installment-specific payments (monthIndex !== null) and lump-sum payments (monthIndex === null)
  const paymentsByMonthIndex = new Map<number, EMIPaymentRecord[]>();
  const lumpSumPayments: EMIPaymentRecord[] = [];
  for (const pay of paymentHistory) {
    if (pay.monthIndex === null || pay.monthIndex === undefined) {
      lumpSumPayments.push(pay);
    } else {
      const list = paymentsByMonthIndex.get(pay.monthIndex) || [];
      list.push(pay);
      paymentsByMonthIndex.set(pay.monthIndex, list);
    }
  }

  let totalAmountPaid = 0;
  let principalRepaid = 0;
  let interestPaid = 0;

  // Apply installment-specific payments first
  for (let idx = 0; idx < baseSlots.length; idx++) {
    const slot = baseSlots[idx];
    const slotPays = paymentsByMonthIndex.get(idx) || [];
    let paidAmt = 0;
    let paidPrin = 0;
    let paidInt = 0;
    let latestDate = slot.paidDate || '';
    let latestMethod = slot.paymentMethod || '';
    let latestRef = slot.referenceNumber || '';

    for (const pay of slotPays) {
      const pAmt = roundCurrency(Number(pay.amount) || 0);
      let pInt = pay.interestComponent;
      let pPrin = pay.principalComponent;

      if (pInt === undefined || pPrin === undefined) {
        const remInt = Math.max(0, roundCurrency((slot.interestComponent || 0) - paidInt));
        pInt = interestRate > 0 ? roundCurrency(Math.min(pAmt, remInt)) : 0;
        pPrin = roundCurrency(Math.max(0, pAmt - pInt));
      }

      paidAmt = roundCurrency(paidAmt + pAmt);
      paidInt = roundCurrency(paidInt + pInt);
      paidPrin = roundCurrency(paidPrin + pPrin);
      if (pay.date && (!latestDate || pay.date >= latestDate)) {
        latestDate = pay.date;
        latestMethod = pay.paymentMethod || latestMethod;
        latestRef = pay.referenceNumber || latestRef;
      }
    }

    slot.paidAmount = paidAmt;
    slot.paidPrincipal = paidPrin;
    slot.paidInterest = paidInt;
    slot.paidDate = latestDate;
    slot.paymentMethod = latestMethod;
    slot.referenceNumber = latestRef;
    slot.remainingAmount = Math.max(0, roundCurrency(slot.scheduledAmount - paidAmt));

    totalAmountPaid = roundCurrency(totalAmountPaid + paidAmt);
    principalRepaid = roundCurrency(principalRepaid + paidPrin);
    interestPaid = roundCurrency(interestPaid + paidInt);
  }

  let lumpSumPrincipal = 0;
  for (const lp of lumpSumPayments) {
    const lpAmt = roundCurrency(Number(lp.amount) || 0);
    const lpInt = roundCurrency(Number(lp.interestComponent) || 0);
    const lpPrin =
      lp.principalComponent !== undefined
        ? roundCurrency(Number(lp.principalComponent) || 0)
        : roundCurrency(Math.max(0, lpAmt - lpInt));
    totalAmountPaid = roundCurrency(totalAmountPaid + lpAmt);
    principalRepaid = roundCurrency(principalRepaid + lpPrin);
    interestPaid = roundCurrency(interestPaid + lpInt);
    lumpSumPrincipal = roundCurrency(lumpSumPrincipal + lpPrin);
  }

  const outstandingPrincipal = Math.max(0, roundCurrency(effectivePrincipal - principalRepaid));

  // If lump-sum principal prepayments exist, dynamically adjust remaining unpaid slots so remaining balance stays reconciled
  if (lumpSumPrincipal > 0.005) {
    let pool = outstandingPrincipal;
    const unpaidIndices: number[] = [];
    for (let idx = 0; idx < baseSlots.length; idx++) {
      const s = baseSlots[idx];
      if (s.status === 'Skipped' || s.status === 'Rescheduled') continue;
      if (s.paidAmount >= s.scheduledAmount - 0.01) continue;
      unpaidIndices.push(idx);
    }

    for (let k = 0; k < unpaidIndices.length; k++) {
      const idx = unpaidIndices[k];
      const slot = baseSlots[idx];
      const isLastUnpaid = k === unpaidIndices.length - 1;

      if (pool <= 0.01) {
        slot.scheduledAmount = slot.paidAmount;
        slot.principalComponent = slot.paidPrincipal || 0;
        slot.interestComponent = slot.paidInterest || 0;
        slot.remainingAmount = 0;
        slot.status = 'Paid';
        continue;
      }

      if (monthlyRate <= 0) {
        const currentRem = Math.max(0, roundCurrency(slot.scheduledAmount - slot.paidAmount));
        const alloc = isLastUnpaid ? pool : roundCurrency(Math.min(pool, currentRem));
        slot.remainingAmount = alloc;
        slot.scheduledAmount = roundCurrency(slot.paidAmount + alloc);
        slot.principalComponent = slot.scheduledAmount;
        slot.interestComponent = 0;
        pool = roundCurrency(Math.max(0, pool - alloc));
      } else {
        const interestForMonth = roundCurrency(pool * monthlyRate);
        const remIntNeeded = Math.max(0, roundCurrency(interestForMonth - (slot.paidInterest || 0)));
        const maxPrinForSlot = Math.max(
          0,
          roundCurrency(plan.installmentAmount - interestForMonth - (slot.paidPrincipal || 0))
        );
        const allocPrin = isLastUnpaid
          ? pool
          : roundCurrency(Math.min(pool, maxPrinForSlot > 0 ? maxPrinForSlot : pool));
        slot.remainingAmount = roundCurrency(allocPrin + remIntNeeded);
        slot.scheduledAmount = roundCurrency(slot.paidAmount + slot.remainingAmount);
        slot.principalComponent = roundCurrency((slot.paidPrincipal || 0) + allocPrin);
        slot.interestComponent = roundCurrency((slot.paidInterest || 0) + remIntNeeded);
        pool = roundCurrency(Math.max(0, pool - allocPrin));
      }
    }
  }

  // Compute definitive installment statuses from dueDate & actual paid amounts
  const schedule = baseSlots.map((slot) => ({
    ...slot,
    status: computeInstallmentStatus(slot, todayISO),
  }));

  const remainingBalance = roundCurrency(
    schedule.reduce((acc, s) => acc + (s.status === 'Skipped' ? 0 : s.remainingAmount), 0)
  );
  const completedInstallmentCount = schedule.filter((s) => s.status === 'Paid').length;
  const remainingInstallments = schedule.filter(
    (s) => s.remainingAmount > 0.01 && s.status !== 'Skipped'
  ).length;
  const nextUnpaid = schedule.find((s) => s.remainingAmount > 0.01 && s.status !== 'Skipped') || null;
  const totalScheduledOrPaid = roundCurrency(
    Math.max(effectivePrincipal, schedule.reduce((acc, s) => acc + s.scheduledAmount, 0))
  );
  const progressPct =
    effectivePrincipal > 0 && outstandingPrincipal <= 0.01 && totalAmountPaid > 0
      ? 100
      : effectivePrincipal > 0
      ? Math.min(100, roundCurrency((principalRepaid / effectivePrincipal) * 100))
      : totalScheduledOrPaid > 0
      ? Math.min(100, roundCurrency((totalAmountPaid / totalScheduledOrPaid) * 100))
      : 0;

  const emiStatus: EMIPlanStatus =
    plan.status === 'Cancelled'
      ? 'Cancelled'
      : (effectivePrincipal > 0 && outstandingPrincipal <= 0.01) ||
        (schedule.length > 0 && remainingInstallments === 0)
      ? 'Completed'
      : plan.status;

  return {
    plan,
    schedule,
    paymentHistory: [...paymentHistory].sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    originalPrincipal: roundCurrency(effectivePrincipal),
    monthlyInstallment: roundCurrency(
      Number(plan.installmentAmount) || calc?.monthlyInstallmentAmount || baseSlots[0]?.scheduledAmount || 0
    ),
    interestRate,
    loanStartDate: plan.startDate || cleanFirstDue,
    emiStartDate: cleanFirstDue,
    nextDueDate: nextUnpaid ? nextUnpaid.dueDate : null,
    totalAmountPaid: roundCurrency(totalAmountPaid),
    principalRepaid: roundCurrency(principalRepaid),
    interestPaid: roundCurrency(interestPaid),
    outstandingPrincipal,
    remainingBalance,
    completedInstallmentCount,
    remainingInstallments,
    totalInstallments: schedule.length,
    progressPct,
    emiStatus,
  };
}

/**
 * Computes interest & principal components for a single installment or lump-sum payment.
 */
export function computePaymentSplit(
  plan: EMIPlan,
  installment: EMIInstallment | null,
  requestedAmount: number,
  isLumpSum: boolean,
  outstandingPrincipal: number
): { appliedAmount: number; principalComponent: number; interestComponent: number } {
  const safeReq = roundCurrency(Math.max(0, Number(requestedAmount) || 0));
  const rate = Math.max(0, Number(plan.interestRate) || Number(plan.customFields?.interestRate) || 0);

  if (isLumpSum || !installment) {
    const applied = roundCurrency(Math.min(safeReq, Math.max(0, outstandingPrincipal)));
    return {
      appliedAmount: applied,
      principalComponent: applied,
      interestComponent: 0,
    };
  }

  const instRem = Math.max(0, roundCurrency(installment.scheduledAmount - installment.paidAmount));
  const applied = roundCurrency(Math.min(safeReq, instRem));
  if (rate <= 0) {
    return {
      appliedAmount: applied,
      principalComponent: applied,
      interestComponent: 0,
    };
  }

  const scheduledInterest = Number(installment.interestComponent) || 0;
  const alreadyPaidInterest = Number(installment.paidInterest) || 0;
  const remInterest = Math.max(0, roundCurrency(scheduledInterest - alreadyPaidInterest));
  const interestComponent = roundCurrency(Math.min(applied, remInterest));
  const principalComponent = roundCurrency(Math.max(0, applied - interestComponent));

  return {
    appliedAmount: applied,
    principalComponent,
    interestComponent,
  };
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
  const states = nonCancelledPlans.map((p) => computeDynamicPlanState(p, emiSchedule, [], todayISO));

  let activeEmiCount = 0;
  let originalPurchaseAmount = 0;
  let totalMonthlyCommitments = 0;
  let totalPaid = 0;
  let remainingBalance = 0;
  let overdueCount = 0;
  const upcomingUnpaidDates: string[] = [];

  for (const st of states) {
    originalPurchaseAmount += convertFn(st.originalPrincipal, st.plan.currency, displayCurrency);
    totalPaid += convertFn(st.totalAmountPaid, st.plan.currency, displayCurrency);
    remainingBalance += convertFn(st.remainingBalance, st.plan.currency, displayCurrency);

    if (st.emiStatus === 'Active') {
      activeEmiCount++;
      totalMonthlyCommitments += convertFn(st.monthlyInstallment, st.plan.currency, displayCurrency);
      if (st.nextDueDate) {
        upcomingUnpaidDates.push(st.nextDueDate);
      }
    }

    for (const inst of st.schedule) {
      if (inst.status === 'Overdue') {
        overdueCount++;
      }
    }
  }

  upcomingUnpaidDates.sort((a, b) => a.localeCompare(b));

  return {
    activeEmiCount,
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
    !tx.emiInstallmentId &&
    !tx.customFields?.isEmiPayment &&
    !tx.customFields?.isLumpSum
  );
}

export function isEMIInstallmentExpenseTransaction(tx: Transaction): boolean {
  return (
    tx.transactionType === 'Expense' &&
    (Boolean(tx.emiInstallmentId) || Boolean(tx.customFields?.isEmiPayment))
  );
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

export function generateLocalId(prefix: string, existingItems: { id: string }[] = []): string {
  const cleanPrefix = prefix.toLowerCase();
  const used = new Set(existingItems.map((item) => item.id));
  for (let attempt = 0; attempt < 5; attempt++) {
    const token =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const candidate = `${cleanPrefix}_${token}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${cleanPrefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function generateLocalPersonId(existingPeople: { id: string }[] = []): string {
  return generateLocalId('person', existingPeople);
}

/**
 * Pure optimistic local state updater so offline creation & payment tracking
 * immediately update UI state, installment statuses, payment history, and duplicate guards,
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
    investments: [...dataset.investments],
    debts: [...dataset.debts],
    customFields: [...dataset.customFields],
    settings: {
      ...dataset.settings,
      lastSyncedAt: now,
    },
    lists: { ...dataset.lists },
    activityLog: [...dataset.activityLog],
  };

  const computeInrEquivalent = (amount: number, currency: string): number | null => {
    if (!Number.isFinite(amount)) return null;
    if (currency === 'INR') return roundCurrency(amount);
    const rate = Number(next.settings?.exchangeRatesToINR?.[currency]);
    return Number.isFinite(rate) && rate > 0 ? roundCurrency(amount * rate) : null;
  };

  const logEntry = (entityType: string, entityId: string, act: string, summary: string) => {
    next.activityLog.unshift({
      id: generateLocalId('log', next.activityLog),
      operationId,
      timestamp: now,
      actor: 'Local Device',
      entityType,
      entityId,
      action: act,
      summary,
    });
  };

  if (action === 'addPerson') {
    const name = String(payload.name || '').trim();
    if (!name) return dataset;
    const id = generateLocalPersonId(next.people);
    next.people.push({
      id,
      name,
      relationship: String(payload.relationship || 'Private Lending').trim(),
      defaultCurrency: String(payload.defaultCurrency || dataset.settings.defaultCurrency || 'INR'),
      phone: String(payload.phone || '').trim(),
      email: String(payload.email || '').trim(),
      notes: String(payload.notes || '').trim(),
      status: (payload.status as 'Active' | 'Inactive' | 'Archived') || 'Active',
      customFields: (payload.customFields as Record<string, string | number | boolean>) || {},
      createdAt: now,
      updatedAt: now,
    });
    logEntry('Person', id, 'CREATE', `Added person ${name}`);
    return next;
  }

  if (action === 'updatePerson') {
    const id = String(payload.id || '').trim();
    const existing = next.people.find((p) => p.id === id);
    if (!existing) return dataset;
    const nextName = payload.name !== undefined ? String(payload.name).trim() || existing.name : existing.name;
    next.people = next.people.map((p) =>
      p.id === id
        ? {
            ...p,
            name: nextName,
            relationship:
              payload.relationship !== undefined
                ? String(payload.relationship).trim()
                : p.relationship,
            defaultCurrency:
              payload.defaultCurrency !== undefined
                ? String(payload.defaultCurrency)
                : p.defaultCurrency,
            phone: payload.phone !== undefined ? String(payload.phone).trim() : p.phone,
            email: payload.email !== undefined ? String(payload.email).trim() : p.email,
            notes: payload.notes !== undefined ? String(payload.notes).trim() : p.notes,
            status: (payload.status as 'Active' | 'Inactive' | 'Archived') || p.status,
            customFields:
              payload.customFields !== undefined
                ? (payload.customFields as Record<string, string | number | boolean>)
                : p.customFields,
            updatedAt: now,
          }
        : p
    );
    if (nextName !== existing.name) {
      next.transactions = next.transactions.map((t) =>
        t.personId === id ? { ...t, personName: nextName, updatedAt: now } : t
      );
      next.emiPlans = next.emiPlans.map((ep) =>
        ep.personId === id ? { ...ep, personName: nextName, updatedAt: now } : ep
      );
      next.emiSchedule = next.emiSchedule.map((es) =>
        es.personId === id ? { ...es, personName: nextName, updatedAt: now } : es
      );
      if (Array.isArray(next.peopleAgreements)) {
        next.peopleAgreements = next.peopleAgreements.map((ag) =>
          ag.personId === id ? { ...ag, personName: nextName, updatedAt: now } : ag
        );
      }
      if (Array.isArray(next.peopleInstallments)) {
        next.peopleInstallments = next.peopleInstallments.map((inst) =>
          inst.personId === id ? { ...inst, personName: nextName, updatedAt: now } : inst
        );
      }
      if (Array.isArray(next.peopleInterestOccurrences)) {
        next.peopleInterestOccurrences = next.peopleInterestOccurrences.map((occ) =>
          occ.personId === id ? { ...occ, personName: nextName, updatedAt: now } : occ
        );
      }
      if (Array.isArray(next.peopleRepayments)) {
        next.peopleRepayments = next.peopleRepayments.map((rep) =>
          rep.personId === id ? { ...rep, personName: nextName, updatedAt: now } : rep
        );
      }
    }
    logEntry('Person', id, 'UPDATE', `Updated person ${nextName}`);
    return next;
  }

  if (action === 'archivePerson' || action === 'restorePerson') {
    const id = String(payload.id || '').trim();
    const targetStatus = action === 'archivePerson' ? 'Archived' : 'Active';
    next.people = next.people.map((p) =>
      p.id === id ? { ...p, status: targetStatus, updatedAt: now } : p
    );
    logEntry('Person', id, action === 'archivePerson' ? 'ARCHIVE' : 'RESTORE', `${targetStatus} person ${id}`);
    return next;
  }

  if (action === 'addTransaction') {
    const personId = String(payload.personId || '').trim();
    const person = next.people.find((p) => p.id === personId);
    const id = generateLocalId('tx', next.transactions);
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
      inrEquivalent: computeInrEquivalent(amount, currency),
      category: String(payload.category || 'Other'),
      paymentMethod: String(payload.paymentMethod || ''),
      referenceNumber: String(payload.referenceNumber || ''),
      notes: String(payload.notes || ''),
      emiPlanId: payload.emiPlanId ? String(payload.emiPlanId) : undefined,
      emiInstallmentId: payload.emiInstallmentId ? String(payload.emiInstallmentId) : undefined,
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
    next.transactions = next.transactions.map((t) => {
      if (t.id !== id) return t;
      const nextPersonId =
        payload.personId !== undefined ? String(payload.personId).trim() : t.personId;
      const matchedPerson = nextPersonId ? next.people.find((p) => p.id === nextPersonId) : undefined;
      const nextAmount = roundCurrency(Number(payload.amount ?? t.amount));
      const nextCurrency = String(payload.currency ?? t.currency);
      return {
        ...t,
        date: String(payload.date ?? t.date),
        personId: nextPersonId,
        personName:
          payload.personName !== undefined && String(payload.personName).trim()
            ? String(payload.personName).trim()
            : matchedPerson?.name || t.personName,
        transactionType: (payload.transactionType as Transaction['transactionType']) || t.transactionType,
        transactionMode: (payload.transactionMode as Transaction['transactionMode']) || t.transactionMode,
        description: String(payload.description ?? t.description),
        amount: nextAmount,
        currency: nextCurrency,
        inrEquivalent: computeInrEquivalent(nextAmount, nextCurrency),
        category: String(payload.category ?? t.category),
        paymentMethod: String(payload.paymentMethod ?? t.paymentMethod),
        referenceNumber: String(payload.referenceNumber ?? t.referenceNumber),
        notes: String(payload.notes ?? t.notes),
        emiPlanId: payload.emiPlanId !== undefined ? String(payload.emiPlanId) : t.emiPlanId,
        reducesPrincipal: Boolean(payload.reducesPrincipal ?? t.reducesPrincipal),
        customFields:
          payload.customFields !== undefined
            ? (payload.customFields as Record<string, string | number | boolean>)
            : t.customFields,
        updatedAt: now,
      };
    });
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

  if (
    action === 'createEMIPlan' ||
    action === 'createCustomEMIExpense' ||
    action === 'createPeopleEMI' ||
    action === 'attachEMIPlanToTransaction'
  ) {
    const existingSourceTxId = String(payload.sourceTransactionId || '').trim();
    const existingSourceTx = existingSourceTxId
      ? next.transactions.find((t) => t.id === existingSourceTxId)
      : undefined;

    const personId = String(payload.personId || existingSourceTx?.personId || '').trim();
    const person = next.people.find((p) => p.id === personId);
    const personName = person?.name || String(payload.personName || existingSourceTx?.personName || 'Personal Expense');
    const planId = generateLocalId('emi', next.emiPlans);

    const planCategory: EMIPlanCategory =
      (payload.planCategory as EMIPlanCategory) ||
      (existingSourceTx?.transactionType === 'Borrowing'
        ? 'Borrowing'
        : existingSourceTx?.transactionType === 'Lending'
        ? 'Lending'
        : 'Expense');

    const isPeopleLoan = planCategory === 'Lending' || planCategory === 'Borrowing';
    const loanStartDate = String(
      payload.startDate || payload.date || existingSourceTx?.date || todayISO
    ).slice(0, 10);
    const firstDueDate = resolveFirstEMIDueDate(
      loanStartDate,
      payload.firstDueDate ? String(payload.firstDueDate) : undefined,
      isPeopleLoan
    );
    const dueDay = Number(payload.dueDay || Number(firstDueDate.slice(8, 10)) || 1);
    const purchaseAmount = roundCurrency(
      Number(payload.totalPrincipal ?? payload.purchaseAmount ?? existingSourceTx?.amount) || 0
    );
    const currency = String(payload.currency || existingSourceTx?.currency || person?.defaultCurrency || 'INR');
    const method: EMICalculationMethod =
      payload.calculationMethod === 'fixed_monthly' ? 'fixed_monthly' : 'fixed_count';
    const interestRate = Math.max(0, Number(payload.interestRate) || 0);
    const planName = String(
      payload.planName || payload.description || existingSourceTx?.description || 'EMI Plan'
    ).trim();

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
        interestRate,
        currency,
        firstDueDate,
        dueDay,
      },
      todayISO
    );

    let sourceTransactionId = existingSourceTx?.id || existingSourceTxId;

    if (existingSourceTx) {
      // Link existing transaction without creating a duplicate main transaction
      next.transactions = next.transactions.map((t) =>
        t.id === existingSourceTx.id
          ? {
              ...t,
              transactionMode: 'EMI',
              emiPlanId: planId,
              updatedAt: now,
            }
          : t
      );
    } else if (action === 'createCustomEMIExpense' || action === 'createPeopleEMI') {
      const txId = generateLocalId('tx', next.transactions);
      sourceTransactionId = txId;
      const mainTxType: Transaction['transactionType'] =
        planCategory === 'Lending'
          ? 'Lending'
          : planCategory === 'Borrowing'
          ? 'Borrowing'
          : 'Expense';
      next.transactions.push({
        id: txId,
        date: loanStartDate,
        personId,
        personName,
        transactionType: mainTxType,
        transactionMode: 'EMI',
        description: String(payload.description || planName).trim(),
        amount: purchaseAmount,
        currency,
        inrEquivalent: null,
        category: String(
          payload.category || (mainTxType === 'Expense' ? 'EMI Purchase' : 'Personal Loan')
        ),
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

    const rawCustomFields: Record<string, string | number | boolean> = {
      ...((payload.customFields as Record<string, string | number | boolean>) || {}),
      interestRate,
      paymentHistoryJson: '[]',
      loanRole: planCategory,
    };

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
      interestRate,
      currency,
      frequency: 'Monthly',
      startDate: loanStartDate,
      firstDueDate,
      dueDay,
      numberOfInstallments: planMeta.numberOfInstallments,
      endDate: installments[installments.length - 1]?.dueDate || firstDueDate,
      status: 'Active',
      paymentHistory: [],
      notes: String(payload.notes || ''),
      customFields: rawCustomFields,
      createdAt: now,
      updatedAt: now,
    };

    next.emiPlans.push(newPlan);
    next.emiSchedule.push(...installments);
    logEntry('EMIPlan', planId, 'CREATE', `Created ${planCategory} EMI "${planName}"`);
    return next;
  }

  if (action === 'recordEMIPayment') {
    const planId = String(payload.emiPlanId || '').trim();
    const rawPlanIdx = next.emiPlans.findIndex((p) => p.id === planId);
    const rawPlan = rawPlanIdx >= 0 ? hydrateEMIPlan(next.emiPlans[rawPlanIdx]) : undefined;
    const planCategory: EMIPlanCategory = rawPlan?.planCategory || 'Expense';

    // Lending repayments are Income; Borrowing and Expense repayments are Expense
    const txType: Transaction['transactionType'] = planCategory === 'Lending' ? 'Income' : 'Expense';
    const category = txType === 'Expense' ? 'EMI Payment' : 'EMI Repayment';

    const paymentDate = String(payload.paymentDate || todayISO).slice(0, 10);
    const paymentMethod = String(payload.paymentMethod || '');
    const referenceNumber = String(payload.referenceNumber || '');
    const notes = String(payload.notes || '');
    const isLumpSum =
      Boolean(payload.isLumpSum) ||
      payload.monthIndex === null ||
      (Array.isArray(payload.allocations) && payload.allocations.length === 0 && Number(payload.amount) > 0);

    if (rawPlan && isLumpSum) {
      const state = computeDynamicPlanState(rawPlan, next.emiSchedule, next.transactions, todayISO);
      if (state.outstandingPrincipal <= 0.01) {
        return next;
      }
      const split = computePaymentSplit(
        rawPlan,
        null,
        Number(payload.amount) || 0,
        true,
        state.outstandingPrincipal
      );
      if (split.appliedAmount <= 0) return next;

      const txId = generateLocalId('tx', next.transactions);
      next.transactions.push({
        id: txId,
        date: paymentDate,
        personId: rawPlan.personId,
        personName: rawPlan.personName || 'Personal Expense',
        transactionType: txType,
        transactionMode: 'EMI',
        description: `${String(payload.planName || rawPlan.planName || 'EMI')} · Lump-sum Payment`,
        amount: split.appliedAmount,
        currency: rawPlan.currency,
        inrEquivalent: null,
        category,
        paymentMethod,
        referenceNumber,
        notes: notes || 'Lump-sum payment',
        emiPlanId: rawPlan.id,
        emiInstallmentId: '',
        status: 'Active',
        customFields: {
          emiLoanRole: planCategory,
          principalComponent: split.principalComponent,
          interestComponent: split.interestComponent,
          isLumpSum: true,
          isEmiPayment: true,
        },
        createdAt: now,
        updatedAt: now,
      });

      const newPayRecord: EMIPaymentRecord = {
        id: `PAY-${txId}`,
        transactionId: txId,
        amount: split.appliedAmount,
        principalComponent: split.principalComponent,
        interestComponent: split.interestComponent,
        date: paymentDate,
        note: notes || 'Lump-sum payment',
        monthIndex: null,
        paymentMethod,
        referenceNumber,
        createdAt: now,
      };

      const updatedHistory = [...(rawPlan.paymentHistory || []), newPayRecord];
      const updatedPlan: EMIPlan = {
        ...rawPlan,
        paymentHistory: updatedHistory,
        customFields: {
          ...rawPlan.customFields,
          paymentHistoryJson: JSON.stringify(updatedHistory),
        },
        updatedAt: now,
      };

      const recomputed = computeDynamicPlanState(updatedPlan, next.emiSchedule, next.transactions, todayISO);
      updatedPlan.status = recomputed.emiStatus;

      next.emiPlans[rawPlanIdx] = updatedPlan;
      // Sync emiSchedule rows with recomputed dynamic schedule
      const otherInsts = next.emiSchedule.filter((i) => i.emiPlanId !== planId);
      next.emiSchedule = [...otherInsts, ...recomputed.schedule];

      logEntry('EMIPayment', planId, 'PAYMENT', `Recorded lump-sum EMI payment on ${paymentDate}`);
      return next;
    }

    const allocations =
      (payload.allocations as { installmentId: string; appliedAmount: number }[]) || [];
    const updatedHistory = [...(rawPlan?.paymentHistory || [])];

    for (const alloc of allocations) {
      const idx = next.emiSchedule.findIndex((i) => i.id === alloc.installmentId);
      if (idx === -1) continue;
      const inst = next.emiSchedule[idx];
      const currentRem = Math.max(0, roundCurrency(inst.scheduledAmount - inst.paidAmount));
      if (currentRem <= 0.01) continue;

      const split = rawPlan
        ? computePaymentSplit(rawPlan, inst, Number(alloc.appliedAmount) || 0, false, currentRem)
        : {
            appliedAmount: roundCurrency(Math.min(Number(alloc.appliedAmount) || 0, currentRem)),
            principalComponent: roundCurrency(Math.min(Number(alloc.appliedAmount) || 0, currentRem)),
            interestComponent: 0,
          };

      if (split.appliedAmount <= 0) continue;

      const monthIdx =
        inst.monthIndex !== undefined ? inst.monthIndex : Math.max(0, inst.installmentNumber - 1);

      const txId = generateLocalId('tx', next.transactions);
      next.transactions.push({
        id: txId,
        date: paymentDate,
        personId: inst.personId,
        personName: inst.personName || rawPlan?.personName || 'Personal Expense',
        transactionType: txType,
        transactionMode: 'EMI',
        description: `${String(payload.planName || rawPlan?.planName || 'EMI')} · Installment #${inst.installmentNumber}`,
        amount: split.appliedAmount,
        currency: inst.currency,
        inrEquivalent: null,
        category,
        paymentMethod,
        referenceNumber,
        notes,
        emiPlanId: inst.emiPlanId,
        emiInstallmentId: inst.id,
        status: 'Active',
        customFields: {
          emiLoanRole: planCategory,
          principalComponent: split.principalComponent,
          interestComponent: split.interestComponent,
          monthIndex: monthIdx,
          isEmiPayment: true,
        },
        createdAt: now,
        updatedAt: now,
      });

      const newPaid = roundCurrency(inst.paidAmount + split.appliedAmount);
      const newPaidPrin = roundCurrency((inst.paidPrincipal || 0) + split.principalComponent);
      const newPaidInt = roundCurrency((inst.paidInterest || 0) + split.interestComponent);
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
        monthIndex: monthIdx,
        paidAmount: newPaid,
        paidPrincipal: newPaidPrin,
        paidInterest: newPaidInt,
        remainingAmount: newRem,
        status: newStatus,
        paidDate: paymentDate,
        paymentMethod,
        referenceNumber,
        notes: notes || inst.notes,
        linkedTransactionIds: [...inst.linkedTransactionIds, txId],
        updatedAt: now,
      };

      updatedHistory.push({
        id: `PAY-${txId}`,
        transactionId: txId,
        amount: split.appliedAmount,
        principalComponent: split.principalComponent,
        interestComponent: split.interestComponent,
        date: paymentDate,
        note: notes,
        monthIndex: monthIdx,
        paymentMethod,
        referenceNumber,
        createdAt: now,
      });
    }

    if (rawPlanIdx >= 0 && rawPlan) {
      const updatedPlan: EMIPlan = {
        ...rawPlan,
        paymentHistory: updatedHistory,
        customFields: {
          ...rawPlan.customFields,
          paymentHistoryJson: JSON.stringify(updatedHistory),
        },
        updatedAt: now,
      };
      const recomputed = computeDynamicPlanState(updatedPlan, next.emiSchedule, next.transactions, todayISO);
      updatedPlan.status = recomputed.emiStatus;
      next.emiPlans[rawPlanIdx] = updatedPlan;
    } else if (planId) {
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

      next.emiPlans = next.emiPlans.map((raw) => {
        const plan = hydrateEMIPlan(raw);
        if (!plan.paymentHistory?.some((p) => p.transactionId === txId)) return raw;
        const nextHist = plan.paymentHistory.map((p) =>
          p.transactionId === txId
            ? {
                ...p,
                date: paymentDate ?? p.date,
                paymentMethod: paymentMethod ?? p.paymentMethod,
                referenceNumber: referenceNumber ?? p.referenceNumber,
                note: notes ?? p.note,
              }
            : p
        );
        return {
          ...plan,
          paymentHistory: nextHist,
          customFields: {
            ...plan.customFields,
            paymentHistoryJson: JSON.stringify(nextHist),
          },
          updatedAt: now,
        };
      });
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

  if (action === 'addInvestment') {
    const name = String(payload.name || '').trim();
    if (!name) return dataset;
    const id = generateLocalId('inv', next.investments);
    const currency = String(payload.currency || next.settings.defaultCurrency || 'INR');
    const cvRaw = payload.currentValue;
    const currentValue =
      cvRaw !== null && cvRaw !== undefined && cvRaw !== '' ? roundCurrency(Number(cvRaw)) : null;
    const inv: Investment = {
      id,
      name,
      category: String(payload.category || 'Other').trim() || 'Other',
      investmentDate: String(payload.investmentDate || todayISO).slice(0, 10),
      amountInvested: roundCurrency(Number(payload.amountInvested) || 0),
      currency,
      currentValue,
      currentValueCurrency: String(payload.currentValueCurrency || currency),
      status: (payload.status as Investment['status']) || 'Active',
      notes: String(payload.notes || '').trim(),
      customFields: (payload.customFields as Record<string, string | number | boolean>) || {},
      createdAt: now,
      updatedAt: now,
    };
    next.investments.push(inv);
    logEntry('Investment', id, 'CREATE', `Added investment ${name}`);
    return next;
  }

  if (action === 'updateInvestment') {
    const id = String(payload.id || '').trim();
    next.investments = next.investments.map((inv) => {
      if (inv.id !== id) return inv;
      const currency = String(payload.currency ?? inv.currency);
      const cvRaw = payload.currentValue;
      const currentValue =
        cvRaw === null || cvRaw === ''
          ? null
          : cvRaw !== undefined
          ? roundCurrency(Number(cvRaw))
          : inv.currentValue;
      return {
        ...inv,
        name: payload.name !== undefined ? String(payload.name).trim() || inv.name : inv.name,
        category: payload.category !== undefined ? String(payload.category).trim() : inv.category,
        investmentDate:
          payload.investmentDate !== undefined
            ? String(payload.investmentDate).slice(0, 10)
            : inv.investmentDate,
        amountInvested:
          payload.amountInvested !== undefined
            ? roundCurrency(Number(payload.amountInvested))
            : inv.amountInvested,
        currency,
        currentValue,
        currentValueCurrency: String(payload.currentValueCurrency ?? currency),
        status: (payload.status as Investment['status']) || inv.status,
        notes: payload.notes !== undefined ? String(payload.notes).trim() : inv.notes,
        customFields:
          payload.customFields !== undefined
            ? (payload.customFields as Record<string, string | number | boolean>)
            : inv.customFields,
        updatedAt: now,
      };
    });
    logEntry('Investment', id, 'UPDATE', `Updated investment ${id}`);
    return next;
  }

  if (action === 'archiveInvestment') {
    const id = String(payload.id || '').trim();
    next.investments = next.investments.map((inv) =>
      inv.id === id ? { ...inv, status: 'Archived', updatedAt: now } : inv
    );
    logEntry('Investment', id, 'ARCHIVE', `Archived investment ${id}`);
    return next;
  }

  if (action === 'addDebt') {
    const creditor = String(payload.creditor || '').trim();
    if (!creditor) return dataset;
    const id = generateLocalId('debt', next.debts);
    const amount = roundCurrency(Number(payload.amount) || 0);
    const amountPaid = roundCurrency(Math.max(0, Number(payload.amountPaid) || 0));
    const outstandingAmount = Math.max(0, roundCurrency(amount - amountPaid));
    const repaymentType =
      payload.repaymentType === 'EMI' || payload.repaymentType === 'Interest'
        ? payload.repaymentType
        : 'One-time';
    const debt: Debt = {
      id,
      creditor,
      description: String(payload.description || '').trim(),
      date: String(payload.date || todayISO).slice(0, 10),
      amount,
      currency: String(payload.currency || next.settings.defaultCurrency || 'INR'),
      amountPaid,
      outstandingAmount,
      status: outstandingAmount <= 0.01 ? 'Settled' : 'Active',
      notes: String(payload.notes || '').trim(),
      repaymentType,
      dueDate: payload.dueDate ? String(payload.dueDate).slice(0, 10) : undefined,
      emiMethod:
        repaymentType === 'EMI'
          ? payload.emiMethod === 'fixed_monthly'
            ? 'fixed_monthly'
            : 'fixed_count'
          : undefined,
      emiInstallmentCount:
        repaymentType === 'EMI' && payload.emiInstallmentCount !== undefined
          ? Number(payload.emiInstallmentCount)
          : undefined,
      emiMonthlyAmount:
        repaymentType === 'EMI' && payload.emiMonthlyAmount !== undefined
          ? roundCurrency(Number(payload.emiMonthlyAmount))
          : undefined,
      monthlyInterestRate:
        repaymentType === 'Interest' && payload.monthlyInterestRate !== undefined
          ? roundCurrency(Number(payload.monthlyInterestRate))
          : undefined,
      firstPaymentDate:
        repaymentType !== 'One-time' && payload.firstPaymentDate
          ? String(payload.firstPaymentDate).slice(0, 10)
          : undefined,
      customFields: (payload.customFields as Record<string, string | number | boolean>) || {},
      createdAt: now,
      updatedAt: now,
    };
    next.debts.push(debt);
    logEntry('Debt', id, 'CREATE', `Added debt ${creditor}`);
    return next;
  }

  if (action === 'updateDebt') {
    const id = String(payload.id || '').trim();
    next.debts = next.debts.map((d) => {
      if (d.id !== id) return d;
      const amount = roundCurrency(Number(payload.amount ?? d.amount));
      const amountPaid = roundCurrency(Math.max(0, Number(payload.amountPaid ?? d.amountPaid)));
      const outstandingAmount = Math.max(0, roundCurrency(amount - amountPaid));
      const repaymentType =
        payload.repaymentType === 'EMI' ||
        payload.repaymentType === 'Interest' ||
        payload.repaymentType === 'One-time'
          ? payload.repaymentType
          : d.repaymentType || 'One-time';
      return {
        ...d,
        creditor:
          payload.creditor !== undefined ? String(payload.creditor).trim() || d.creditor : d.creditor,
        description:
          payload.description !== undefined ? String(payload.description).trim() : d.description,
        date: payload.date !== undefined ? String(payload.date).slice(0, 10) : d.date,
        amount,
        currency: String(payload.currency ?? d.currency),
        amountPaid,
        outstandingAmount,
        status:
          (payload.status as Debt['status']) || (outstandingAmount <= 0.01 ? 'Settled' : 'Active'),
        notes: payload.notes !== undefined ? String(payload.notes).trim() : d.notes,
        repaymentType,
        dueDate:
          payload.dueDate !== undefined
            ? payload.dueDate
              ? String(payload.dueDate).slice(0, 10)
              : undefined
            : d.dueDate,
        emiMethod:
          repaymentType === 'EMI'
            ? payload.emiMethod === 'fixed_monthly' || payload.emiMethod === 'fixed_count'
              ? payload.emiMethod
              : d.emiMethod || 'fixed_count'
            : undefined,
        emiInstallmentCount:
          repaymentType === 'EMI'
            ? payload.emiInstallmentCount !== undefined
              ? Number(payload.emiInstallmentCount)
              : d.emiInstallmentCount
            : undefined,
        emiMonthlyAmount:
          repaymentType === 'EMI'
            ? payload.emiMonthlyAmount !== undefined
              ? roundCurrency(Number(payload.emiMonthlyAmount))
              : d.emiMonthlyAmount
            : undefined,
        monthlyInterestRate:
          repaymentType === 'Interest'
            ? payload.monthlyInterestRate !== undefined
              ? roundCurrency(Number(payload.monthlyInterestRate))
              : d.monthlyInterestRate
            : undefined,
        firstPaymentDate:
          repaymentType !== 'One-time'
            ? payload.firstPaymentDate
              ? String(payload.firstPaymentDate).slice(0, 10)
              : d.firstPaymentDate
            : undefined,
        customFields:
          payload.customFields !== undefined
            ? (payload.customFields as Record<string, string | number | boolean>)
            : d.customFields,
        updatedAt: now,
      };
    });
    logEntry('Debt', id, 'UPDATE', `Updated debt`);
    return next;
  }

  if (action === 'settleDebt') {
    const id = String(payload.id || '').trim();
    next.debts = next.debts.map((d) =>
      d.id === id
        ? { ...d, amountPaid: d.amount, outstandingAmount: 0, status: 'Settled', updatedAt: now }
        : d
    );
    logEntry('Debt', id, 'SETTLE', `Settled debt ${id}`);
    return next;
  }

  if (action === 'archiveDebt') {
    const id = String(payload.id || '').trim();
    next.debts = next.debts.map((d) =>
      d.id === id ? { ...d, status: 'Archived', updatedAt: now } : d
    );
    logEntry('Debt', id, 'ARCHIVE', `Archived debt ${id}`);
    return next;
  }

  if (action === 'updateSettings') {
    const incoming = (payload.settings || {}) as Partial<AppSettings>;
    next.settings = {
      ...next.settings,
      ...incoming,
      exchangeRatesToINR: {
        ...next.settings.exchangeRatesToINR,
        ...(incoming.exchangeRatesToINR || {}),
      },
      lastSyncedAt: now,
    };
    logEntry('Settings', 'SETTINGS', 'UPDATE', 'Updated application settings');
    return next;
  }

  if (action === 'updateLists') {
    const incoming = (payload.lists || {}) as Partial<ListsConfig>;
    next.lists = {
      ...next.lists,
      ...incoming,
    };
    logEntry('Lists', 'LISTS', 'UPDATE', 'Updated configurable lists');
    return next;
  }

  if (action === 'addCustomField') {
    const label = String(payload.label || '').trim();
    if (!label) return dataset;
    const id = generateLocalId('field', next.customFields);
    const key =
      String(payload.key || '').trim() ||
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') ||
      id.toLowerCase();
    const field: CustomFieldDefinition = {
      id,
      entity: (payload.entity as CustomFieldEntity) || 'Transactions',
      label,
      key,
      fieldType: (payload.fieldType as CustomFieldType) || 'Short text',
      options: Array.isArray(payload.options) ? payload.options.map((x) => String(x)) : [],
      required: Boolean(payload.required),
      visible: payload.visible !== false,
      order: Number(payload.order) || 0,
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    next.customFields.push(field);
    logEntry('CustomField', id, 'CREATE', `Added custom field ${label}`);
    return next;
  }

  if (action === 'updateCustomField') {
    const id = String(payload.id || '').trim();
    next.customFields = next.customFields.map((f) =>
      f.id === id
        ? {
            ...f,
            label: payload.label !== undefined ? String(payload.label).trim() || f.label : f.label,
            fieldType:
              payload.fieldType !== undefined
                ? (payload.fieldType as CustomFieldType)
                : f.fieldType,
            options: Array.isArray(payload.options)
              ? payload.options.map((x) => String(x))
              : f.options,
            required: payload.required !== undefined ? Boolean(payload.required) : f.required,
            visible: payload.visible !== undefined ? Boolean(payload.visible) : f.visible,
            order: payload.order !== undefined ? Number(payload.order) : f.order,
            updatedAt: now,
          }
        : f
    );
    logEntry('CustomField', id, 'UPDATE', `Updated custom field ${id}`);
    return next;
  }

  if (action === 'archiveCustomField') {
    const id = String(payload.id || '').trim();
    next.customFields = next.customFields.map((f) =>
      f.id === id ? { ...f, archived: true, updatedAt: now } : f
    );
    logEntry('CustomField', id, 'ARCHIVE', `Archived custom field ${id}`);
    return next;
  }

  if (action === 'restoreBackup' && payload.dataset && typeof payload.dataset === 'object') {
    const imported = payload.dataset as FinanceDataset;
    const restored: FinanceDataset = {
      ...next,
      ...imported,
      settings: {
        ...next.settings,
        ...(imported.settings || {}),
        lastSyncedAt: now,
      },
      activityLog: [
        {
          id: generateLocalId('log', imported.activityLog || []),
          operationId,
          timestamp: now,
          actor: 'Local Device',
          entityType: 'System',
          entityId: 'BACKUP',
          action: 'IMPORT',
          summary: 'Restored local data from JSON backup.',
        },
        ...(Array.isArray(imported.activityLog) ? imported.activityLog : []),
      ],
    };
    return restored;
  }

  if (action === 'importWorkbookSeed') {
    logEntry('System', 'LOCAL_DB', 'VERIFY', 'Verified local storage dataset structure.');
    return next;
  }

  return dataset;
}
