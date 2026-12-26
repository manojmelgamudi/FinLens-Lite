export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED' | string;

export type ThemeMode = 'light' | 'dark' | 'system';

export type TransactionType =
  | 'Expense'
  | 'Lending'
  | 'Borrowing'
  | 'Repayment'
  | 'Income'
  | 'Interest Earned'
  | 'Interest Adjustment'
  | 'Fee'
  | 'Other Adjustment';

export type TransactionMode = 'One-time' | 'EMI';

export type TransactionStatus = 'Active' | 'Reversed' | 'Archived';

export type EMIFrequency = 'Monthly';

export type EMIPlanType = 'Fixed' | 'Flexible';

export type EMICalculationMethod = 'fixed_count' | 'fixed_monthly';

export type EMIPlanCategory = 'Expense' | 'Lending' | 'Borrowing';

export type EMIPlanStatus = 'Active' | 'Paused' | 'Completed' | 'Cancelled';

export type EMIInstallmentStatus =
  | 'Upcoming'
  | 'Pending'
  | 'Partial'
  | 'Paid'
  | 'Overdue'
  | 'Partially Paid'
  | 'Skipped'
  | 'Rescheduled';

export interface EMIPaymentRecord {
  id: string;
  amount: number;
  date: string; // ISO YYYY-MM-DD
  note: string;
  monthIndex: number | null; // 0-based installment month index, or null for general lump-sum payment
  principalComponent?: number;
  interestComponent?: number;
  transactionId?: string;
  paymentMethod?: string;
  referenceNumber?: string;
  createdAt?: string;
}

export type CustomFieldEntity =
  | 'People'
  | 'People Agreements'
  | 'Transactions'
  | 'EMI Plans'
  | 'EMI Schedule'
  | 'Investments'
  | 'Debts';

export type CustomFieldType =
  | 'Short text'
  | 'Long text'
  | 'Number'
  | 'Currency'
  | 'Date'
  | 'Dropdown'
  | 'Checkbox'
  | 'Yes/No';

export interface Person {
  id: string; // unique local ID
  name: string;
  relationship: string;
  defaultCurrency: CurrencyCode;
  phone: string;
  email: string;
  notes: string;
  status: 'Active' | 'Inactive' | 'Archived';
  customFields: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface Transaction {
  id: string; // e.g., T001
  date: string; // ISO YYYY-MM-DD or '' if legacy undated
  personId: string;
  personName: string;
  transactionType: TransactionType;
  transactionMode: TransactionMode;
  description: string;
  amount: number;
  currency: CurrencyCode;
  inrEquivalent: number | null;
  category: string;
  paymentMethod: string;
  referenceNumber: string;
  notes: string;
  emiPlanId?: string;
  emiInstallmentId?: string;
  reducesPrincipal?: boolean; // true for Interest Adjustment marked as balance reduction (like T005)
  status: TransactionStatus;
  reversedTransactionId?: string;
  customFields: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface EMIPlan {
  id: string; // unique local ID
  personId: string;
  personName: string;
  planName: string;
  planType: EMIPlanType;
  calculationMethod?: EMICalculationMethod;
  planCategory?: EMIPlanCategory;
  sourceTransactionId?: string;
  totalPrincipal: number; // Original loan or purchase amount
  installmentAmount: number; // Monthly installment amount
  interestRate?: number; // Annual percentage rate (0 for zero-interest)
  currency: CurrencyCode;
  frequency: EMIFrequency | string;
  customIntervalDays?: number;
  startDate: string;
  firstDueDate: string;
  dueDay: number;
  numberOfInstallments: number;
  endDate: string;
  status: EMIPlanStatus;
  paymentHistory?: EMIPaymentRecord[];
  notes: string;
  customFields: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface EMIInstallment {
  id: string; // e.g., INS001
  emiPlanId: string;
  personId: string;
  personName: string;
  installmentNumber: number;
  monthIndex?: number; // 0-based index corresponding to EMIPaymentRecord.monthIndex
  dueDate: string; // ISO YYYY-MM-DD
  scheduledAmount: number;
  principalComponent?: number;
  interestComponent?: number;
  paidAmount: number;
  paidPrincipal?: number;
  paidInterest?: number;
  remainingAmount: number;
  currency: CurrencyCode;
  status: EMIInstallmentStatus;
  linkedTransactionIds: string[];
  paidDate?: string;
  paymentMethod?: string;
  referenceNumber?: string;
  notes: string;
  customFields: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface Investment {
  id: string; // unique local ID
  name: string;
  category: string;
  investmentDate: string;
  amountInvested: number;
  currency: CurrencyCode;
  currentValue: number | null;
  currentValueCurrency: CurrencyCode;
  status: 'Active' | 'Exited' | 'Archived';
  notes: string;
  customFields: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface Debt {
  id: string; // unique local ID
  creditor: string;
  description: string;
  date: string;
  amount: number;
  currency: CurrencyCode;
  amountPaid: number;
  outstandingAmount: number;
  status: 'Active' | 'Settled' | 'Archived';
  notes: string;
  repaymentType?: PeopleRepaymentType;
  dueDate?: string;
  emiMethod?: PeopleEMIMethod;
  emiInstallmentCount?: number;
  emiMonthlyAmount?: number;
  monthlyInterestRate?: number;
  firstPaymentDate?: string;
  customFields: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface CustomFieldDefinition {
  id: string;
  entity: CustomFieldEntity;
  label: string;
  key: string;
  fieldType: CustomFieldType;
  options: string[]; // for Dropdown
  required: boolean;
  visible: boolean;
  order: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  appName: string;
  userName?: string;
  defaultCurrency: CurrencyCode;
  supportedCurrencies: CurrencyCode[];
  exchangeRatesToINR: Record<string, number>; // e.g. { INR: 1, USD: 84.5, EUR: 91.2, GBP: 107.4, AED: 23.0 }
  dateFormat: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
  numberFormat: 'en-IN' | 'en-US';
  theme: ThemeMode;
  language: string;
  sessionTimeoutMinutes: number;
  pinLength: number;
  treatInterestAdjustmentAsBalanceReductionDefault: boolean;
  biometricEnabled: boolean;
  lastSyncedAt?: string;
}

export interface ListsConfig {
  transactionTypes: TransactionType[];
  categories: string[];
  paymentMethods: string[];
  emiFrequencies: EMIFrequency[];
  currencies: CurrencyCode[];
  relationshipTypes: string[];
  investmentCategories: string[];
  paymentStatuses: EMIInstallmentStatus[];
}

export interface ActivityLogEntry {
  id: string;
  operationId: string;
  timestamp: string;
  actor: string;
  entityType: string;
  entityId: string;
  action: string;
  summary: string;
  details?: string;
}

export interface FinanceDataset {
  people: Person[];
  transactions: Transaction[];
  emiPlans: EMIPlan[];
  emiSchedule: EMIInstallment[];
  investments: Investment[];
  debts: Debt[];
  customFields: CustomFieldDefinition[];
  settings: AppSettings;
  lists: ListsConfig;
  activityLog: ActivityLogEntry[];
  peopleAgreements?: PeopleAgreement[];
  peopleInstallments?: PeopleInstallment[];
  peopleInterestOccurrences?: PeopleInterestOccurrence[];
  peopleRepayments?: PeopleRepayment[];
  peopleMigrationMeta?: PeopleMigrationMeta;
}

export type SyncState = 'synced' | 'syncing' | 'failed' | 'offline' | 'pending';

export interface PendingSyncOperation {
  operationId: string;
  action: string;
  payload: Record<string, unknown>;
  createdAt: string;
  description: string;
  retries: number;
  lastError?: string;
}

export interface PersonFinancialSummary {
  person: Person;
  totalLentDisplay: number;
  totalRepaidDisplay: number;
  principalOutstandingDisplay: number;
  interestEarnedDisplay: number;
  interestOutstandingDisplay: number;
  totalLentByCurrency: Record<string, number>;
  principalOutstandingByCurrency: Record<string, number>;
  totalBorrowedDisplay: number;
  totalBorrowedRepaidDisplay: number;
  borrowedOutstandingDisplay: number;
  totalBorrowedByCurrency: Record<string, number>;
  borrowedOutstandingByCurrency: Record<string, number>;
  activeEmiPlansCount: number;
  nextEmiDueDate: string | null;
  nextEmiAmount: number | null;
  nextEmiCurrency: CurrencyCode | null;
  emiStatusSummary: 'On Track' | 'Due Today' | 'Overdue' | 'Completed' | 'No EMI';
  hasReconciliationNote: boolean;
}

export interface DateRangeFilter {
  preset: 'this_month' | 'last_month' | 'last_3_months' | 'last_6_months' | 'this_year' | 'all' | 'custom';
  startDate?: string;
  endDate?: string;
}

// ---------------------------------------------------------------------------
// New Structured People Module Transaction Model (Lending & Borrowing)
// Strictly independent of Expenses, Income, Debts, Investments & Cash Flow.
// ---------------------------------------------------------------------------

export type PeopleDirection = 'Lending' | 'Borrowing';

export type PeopleRepaymentType = 'One-time' | 'EMI' | 'Interest';

export type PeopleEMIMethod = 'fixed_count' | 'fixed_monthly';

export type PeopleAgreementStatus = 'Active' | 'Completed' | 'Archived';

export type PeopleOccurrenceStatus =
  | 'Upcoming'
  | 'Pending'
  | 'Partial'
  | 'Paid'
  | 'Overdue'
  | 'Skipped';

export interface PeopleAgreement {
  id: string; // e.g. AGR001
  personId: string;
  personName: string;
  direction: PeopleDirection;
  title: string;
  repaymentType: PeopleRepaymentType;
  principalAmount: number;
  currency: CurrencyCode;
  transactionDate: string; // YYYY-MM-DD (local date-only), or '' for legacy undated records
  dueDate?: string; // Optional due date for One-time or optional deadline for Interest
  firstPaymentDate?: string; // First scheduled EMI or Interest date
  dueDay?: number; // Calendar day (1-31) for consistent month-end clamping
  category: string;
  notes: string;
  // EMI-specific configuration
  emiMethod?: PeopleEMIMethod;
  emiInstallmentCount?: number;
  emiMonthlyAmount?: number;
  // Interest-specific configuration (percentage per month on outstanding principal)
  monthlyInterestRate?: number;
  // Lifecycle & audit
  status: PeopleAgreementStatus;
  archivedFromStatus?: 'Active' | 'Completed';
  legacyTransactionId?: string;
  needsReview?: boolean;
  reviewNote?: string;
  customFields: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface PeopleInstallment {
  id: string; // e.g. AGR001-I01
  agreementId: string;
  personId: string;
  personName: string;
  installmentNumber: number;
  dueDate: string; // YYYY-MM-DD
  scheduledAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  status: PeopleOccurrenceStatus;
  paidDate?: string;
  skipped?: boolean;
  skippedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PeopleInterestOccurrence {
  id: string; // e.g. AGR001-INT01
  agreementId: string;
  personId: string;
  personName: string;
  periodNumber: number;
  dueDate: string; // YYYY-MM-DD
  principalBasis: number; // Outstanding principal on which interest is calculated
  interestRate: number; // Monthly interest %
  expectedInterest: number;
  paidAmount: number;
  remainingAmount: number;
  status: PeopleOccurrenceStatus;
  paidDate?: string;
  skipped?: boolean;
  skippedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PeopleRepaymentRevision {
  updatedAt: string;
  previousTotal: number;
  previousPrincipal: number;
  previousInterest: number;
  previousDate: string;
  note: string;
}

export interface PeopleRepayment {
  id: string; // e.g. PAY001
  agreementId: string;
  personId: string;
  personName: string;
  paymentDate: string; // YYYY-MM-DD
  totalAmount: number;
  principalComponent: number;
  interestComponent: number;
  installmentId?: string;
  interestOccurrenceId?: string;
  paymentMethod: string;
  referenceNumber: string;
  notes: string;
  currency: CurrencyCode;
  legacyTransactionId?: string;
  operationId?: string;
  revisionHistory?: PeopleRepaymentRevision[];
  createdAt: string;
  updatedAt: string;
}

export interface PeopleMigrationMeta {
  version: number;
  migratedAt: string;
  backupKey: string;
  migratedTxIds: string[];
  needsReviewIds: string[];
}
