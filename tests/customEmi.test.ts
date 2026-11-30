import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonthsWithDueDay,
  applyOptimisticFinanceAction,
  calculateCustomEMI,
  computeEMIOverviewMetrics,
  computeExpenseSummary,
  computeInstallmentStatus,
  generateCustomEMISchedule,
  isEMIInstallmentExpenseTransaction,
  isFinancedEMIPurchaseTransaction,
} from '../src/utils/customEmi.ts';
import type { FinanceDataset } from '../src/types/finance.ts';

function createEmptyDataset(): FinanceDataset {
  return {
    settings: {
      appName: 'FinLens',
      defaultCurrency: 'INR',
      supportedCurrencies: ['INR', 'USD'],
      exchangeRatesToINR: { INR: 1, USD: 84.5 },
      dateFormat: 'YYYY-MM-DD',
      numberFormat: 'en-IN',
      theme: 'system',
      language: 'en',
      sessionTimeoutMinutes: 30,
      pinLength: 4,
      treatInterestAdjustmentAsBalanceReductionDefault: false,
      biometricEnabled: false,
      lastSyncedAt: '2026-01-01T00:00:00.000Z',
    },
    lists: {
      currencies: ['INR', 'USD'],
      transactionTypes: ['Expense', 'Lending', 'Repayment', 'Interest Earned', 'Interest Adjustment'],
      emiFrequencies: ['Monthly'],
      paymentStatuses: ['Upcoming', 'Pending', 'Partial', 'Paid', 'Overdue'],
      investmentCategories: ['Stocks'],
      relationshipTypes: ['Merchant', 'Friend', 'Family'],
      categories: ['EMI Purchase', 'EMI Payment', 'Other'],
      paymentMethods: ['UPI', 'Bank Transfer', 'Card', 'Cash'],
    },
    people: [
      {
        id: 'P001',
        name: 'Mac Store',
        relationship: 'Merchant',
        defaultCurrency: 'INR',
        phone: '',
        email: '',
        status: 'Active',
        notes: '',
        customFields: {},
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    transactions: [],
    emiPlans: [],
    emiSchedule: [],
    investments: [],
    debts: [],
    customFields: [],
    activityLog: [],
  };
}

describe('Custom EMI Calculation Engine', () => {
  it('calculates zero-interest fixed_count evenly and adjusts uneven final installment', () => {
    const even = calculateCustomEMI({
      purchaseAmount: 12000,
      calculationMethod: 'fixed_count',
      installmentCount: 6,
    });
    assert.equal(even.numberOfInstallments, 6);
    assert.equal(even.monthlyInstallmentAmount, 2000);
    assert.equal(even.finalInstallmentAmount, 2000);
    assert.equal(even.hasUnevenFinal, false);
    assert.equal(
      even.installmentAmounts.reduce((a, b) => a + b, 0),
      12000
    );

    const uneven = calculateCustomEMI({
      purchaseAmount: 10000,
      calculationMethod: 'fixed_count',
      installmentCount: 3,
    });
    assert.equal(uneven.numberOfInstallments, 3);
    assert.deepEqual(uneven.installmentAmounts, [3333.33, 3333.33, 3333.34]);
    assert.equal(uneven.hasUnevenFinal, true);
    assert.equal(
      Number(uneven.installmentAmounts.reduce((a, b) => a + b, 0).toFixed(2)),
      10000
    );
  });

  it('calculates fixed_monthly and adjusts final installment to remaining balance', () => {
    const uneven = calculateCustomEMI({
      purchaseAmount: 1000,
      calculationMethod: 'fixed_monthly',
      monthlyInstallmentAmount: 300,
    });
    assert.equal(uneven.numberOfInstallments, 4);
    assert.deepEqual(uneven.installmentAmounts, [300, 300, 300, 100]);
    assert.equal(uneven.finalInstallmentAmount, 100);
    assert.equal(uneven.hasUnevenFinal, true);

    const single = calculateCustomEMI({
      purchaseAmount: 500,
      calculationMethod: 'fixed_monthly',
      monthlyInstallmentAmount: 750,
    });
    assert.equal(single.numberOfInstallments, 1);
    assert.deepEqual(single.installmentAmounts, [500]);
    assert.equal(single.hasUnevenFinal, false);
  });
});

describe('Month-end & Leap Year Scheduling', () => {
  it('clamps month-end 31st dates across non-leap February and 30-day months', () => {
    assert.equal(addMonthsWithDueDay('2025-01-31', 0, 31), '2025-01-31');
    assert.equal(addMonthsWithDueDay('2025-01-31', 1, 31), '2025-02-28');
    assert.equal(addMonthsWithDueDay('2025-01-31', 2, 31), '2025-03-31');
    assert.equal(addMonthsWithDueDay('2025-01-31', 3, 31), '2025-04-30');
  });

  it('handles leap year Feb 29 accurately and clamps next year Feb 28', () => {
    assert.equal(addMonthsWithDueDay('2024-01-31', 1, 31), '2024-02-29');
    assert.equal(addMonthsWithDueDay('2024-01-31', 2, 31), '2024-03-31');
    assert.equal(addMonthsWithDueDay('2024-02-29', 12, 29), '2025-02-28');
    assert.equal(addMonthsWithDueDay('2024-02-29', 48, 29), '2028-02-29');
  });

  it('generates schedule with Upcoming, Pending, Partial, Paid, and Overdue statuses', () => {
    const { installments } = generateCustomEMISchedule(
      {
        id: 'EMI001',
        personId: '',
        personName: 'Personal Expense',
        planName: 'Laptop',
        purchaseAmount: 1000,
        calculationMethod: 'fixed_monthly',
        monthlyInstallmentAmount: 350,
        currency: 'USD',
        firstDueDate: '2026-02-05',
        dueDay: 5,
      },
      '2026-03-03'
    );

    assert.equal(installments.length, 3);
    assert.equal(installments[0].status, 'Overdue');
    assert.equal(installments[1].status, 'Pending');
    assert.equal(installments[2].status, 'Upcoming');

    const partialStatus = computeInstallmentStatus(
      { scheduledAmount: 350, paidAmount: 100, dueDate: '2026-03-15', status: 'Pending' },
      '2026-03-10'
    );
    assert.equal(partialStatus, 'Partial');

    const paidStatus = computeInstallmentStatus(
      { scheduledAmount: 350, paidAmount: 350, dueDate: '2026-01-05', status: 'Overdue' },
      '2026-03-10'
    );
    assert.equal(paidStatus, 'Paid');
  });
});

describe('Offline Sync, Partial Payments, Duplicate & Double-Counting Prevention', () => {
  it('links Expense purchase without creating future installment expenses and avoids double counting', () => {
    let ds = createEmptyDataset();

    // Add one-time expense (Rs 1500)
    ds = applyOptimisticFinanceAction(
      ds,
      'addTransaction',
      {
        date: '2026-03-01',
        personId: '',
        personName: 'Personal Expense',
        transactionType: 'Expense',
        transactionMode: 'One-time',
        description: 'Groceries',
        amount: 1500,
        currency: 'INR',
      },
      'op-1',
      '2026-03-01'
    );

    // Create Expense converted to Custom EMI (Rs 10,000 over 4 months = Rs 2500/mo)
    ds = applyOptimisticFinanceAction(
      ds,
      'createCustomEMIExpense',
      {
        date: '2026-03-05',
        personId: '',
        personName: 'Personal Expense',
        planName: 'Phone Purchase',
        purchaseAmount: 10000,
        calculationMethod: 'fixed_count',
        numberOfInstallments: 4,
        currency: 'INR',
        firstDueDate: '2026-04-05',
        dueDay: 5,
      },
      'op-2',
      '2026-03-05'
    );

    // Should have exactly 1 financed purchase transaction + 1 one-time expense (NO future installment transactions)
    assert.equal(ds.emiPlans.length, 1);
    assert.equal(ds.emiSchedule.length, 4);
    assert.equal(ds.transactions.length, 2);

    const parentTx = ds.transactions.find((t) => t.emiPlanId === 'EMI001')!;
    assert.equal(isFinancedEMIPurchaseTransaction(parentTx), true);
    assert.equal(ds.emiPlans[0].sourceTransactionId, parentTx.id);

    // Before paying any EMI installment, actual expense outflow must ONLY count Groceries (1500)
    const prePaySummary = computeExpenseSummary(ds.transactions, 'INR', (a) => a);
    assert.equal(prePaySummary.actualExpenseOutflow, 1500);
    assert.equal(prePaySummary.financedPurchasesExcluded, 10000);
    assert.equal(prePaySummary.emiInstallmentsPaid, 0);

    // Record partial payment (Rs 1000) on Installment #1
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: 'EMI001',
        planName: 'Phone Purchase',
        paymentDate: '2026-04-02',
        paymentMethod: 'UPI',
        referenceNumber: 'UTR-1001',
        notes: 'First partial payment',
        allocations: [{ installmentId: 'EMI001-I01', appliedAmount: 1000 }],
      },
      'op-3',
      '2026-04-02'
    );

    const inst1AfterPartial = ds.emiSchedule.find((i) => i.id === 'EMI001-I01')!;
    assert.equal(inst1AfterPartial.paidAmount, 1000);
    assert.equal(inst1AfterPartial.remainingAmount, 1500);
    assert.equal(inst1AfterPartial.status, 'Partial');
    assert.equal(inst1AfterPartial.paymentMethod, 'UPI');
    assert.equal(inst1AfterPartial.referenceNumber, 'UTR-1001');

    // Duplicate operationId retry must NOT create another transaction or double-add payment
    const beforeDupCount = ds.transactions.length;
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: 'EMI001',
        planName: 'Phone Purchase',
        paymentDate: '2026-04-02',
        paymentMethod: 'UPI',
        referenceNumber: 'UTR-1001',
        allocations: [{ installmentId: 'EMI001-I01', appliedAmount: 1000 }],
      },
      'op-3',
      '2026-04-02'
    );
    assert.equal(ds.transactions.length, beforeDupCount);

    // Complete remaining Rs 1500 on Installment #1 (attempt overpayment Rs 5000 -> clamped to 1500)
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: 'EMI001',
        planName: 'Phone Purchase',
        paymentDate: '2026-04-05',
        paymentMethod: 'Bank Transfer',
        referenceNumber: 'NEFT-2002',
        allocations: [{ installmentId: 'EMI001-I01', appliedAmount: 5000 }],
      },
      'op-4',
      '2026-04-05'
    );

    const inst1Paid = ds.emiSchedule.find((i) => i.id === 'EMI001-I01')!;
    assert.equal(inst1Paid.paidAmount, 2500);
    assert.equal(inst1Paid.remainingAmount, 0);
    assert.equal(inst1Paid.status, 'Paid');

    // Trying to pay Installment #1 again even with a new operationId must do nothing
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: 'EMI001',
        paymentDate: '2026-04-06',
        allocations: [{ installmentId: 'EMI001-I01', appliedAmount: 500 }],
      },
      'op-5',
      '2026-04-06'
    );
    assert.equal(inst1Paid.linkedTransactionIds.length, 2);

    // Verify expense totals after paying Rs 2500 on EMI: 1500 (Groceries) + 2500 (EMI payments) = 4000 (NO 10,000 double count!)
    const postPaySummary = computeExpenseSummary(ds.transactions, 'INR', (a) => a);
    assert.equal(postPaySummary.oneTimeExpenses, 1500);
    assert.equal(postPaySummary.emiInstallmentsPaid, 2500);
    assert.equal(postPaySummary.actualExpenseOutflow, 4000);
    assert.equal(postPaySummary.financedPurchasesExcluded, 10000);

    const paymentTxs = ds.transactions.filter(isEMIInstallmentExpenseTransaction);
    assert.equal(paymentTxs.length, 2);

    // Edit payment details on payment tx + installment
    ds = applyOptimisticFinanceAction(
      ds,
      'updateEMIPaymentDetails',
      {
        transactionId: paymentTxs[1].id,
        installmentId: 'EMI001-I01',
        paymentDate: '2026-04-04',
        paymentMethod: 'Card',
        referenceNumber: 'CARD-999',
        notes: 'Corrected reference',
      },
      'op-6',
      '2026-04-05'
    );
    const updatedTx = ds.transactions.find((t) => t.id === paymentTxs[1].id)!;
    assert.equal(updatedTx.date, '2026-04-04');
    assert.equal(updatedTx.paymentMethod, 'Card');
    assert.equal(updatedTx.referenceNumber, 'CARD-999');

    // Overview metrics check
    const overview = computeEMIOverviewMetrics(ds.emiPlans, ds.emiSchedule, 'INR', (a) => a, '2026-04-06');
    assert.equal(overview.activeEmiCount, 1);
    assert.equal(overview.originalPurchaseAmount, 10000);
    assert.equal(overview.totalMonthlyCommitments, 2500);
    assert.equal(overview.totalPaid, 2500);
    assert.equal(overview.remainingBalance, 7500);
    assert.equal(overview.nextDueDate, '2026-05-05');
  });
});
