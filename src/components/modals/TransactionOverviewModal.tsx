import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { formatCurrency } from '../../utils/calculations';
import { UnifiedTransactionRow } from '../../utils/unifiedTransactions';
import { BottomSheet } from '../common/BottomSheet';

interface TransactionOverviewModalProps {
  row: UnifiedTransactionRow | null;
  onClose: () => void;
  onViewTransaction: (row: UnifiedTransactionRow) => void;
}

function amountColorClass(visualKind: UnifiedTransactionRow['visualKind']): string {
  switch (visualKind) {
    case 'Lending':
    case 'AgreementLending':
    case 'Income':
    case 'Interest Earned':
      return 'text-[#34C759] dark:text-[#30D158]';
    case 'Expense':
    case 'Recurring':
    case 'Debt':
      return 'text-[#FF3B30] dark:text-[#FF453A]';
    case 'Borrowing':
    case 'AgreementBorrowing':
      return 'text-[#FF9F0A]';
    case 'Investment':
      return 'text-[#007AFF] dark:text-[#0A84FF]';
    default:
      return 'text-[#1D1D1F] dark:text-[#F5F5F7]';
  }
}

export const TransactionOverviewModal: React.FC<TransactionOverviewModalProps> = ({
  row,
  onClose,
  onViewTransaction,
}) => {
  const { dataset } = useFinance();
  const numFmt = dataset.settings.numberFormat;

  const details: Array<{ label: string; value: string }> = row
    ? [
        row.personName ? { label: 'Person', value: row.personName } : null,
        row.displayDate ? { label: 'Date', value: row.displayDate } : null,
        row.paymentMethod ? { label: 'Method', value: row.paymentMethod } : null,
        row.referenceNumber ? { label: 'Reference', value: row.referenceNumber } : null,
        row.status && row.status !== 'Active' ? { label: 'Status', value: row.status } : null,
        row.notes ? { label: 'Notes', value: row.notes } : null,
      ].filter((item): item is { label: string; value: string } => Boolean(item))
    : [];

  return (
    <BottomSheet
      open={Boolean(row)}
      onClose={onClose}
      title={row?.title || 'Transaction'}
      subtitle={row?.directionLabel || row?.filterType || undefined}
      footer={
        row ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onViewTransaction(row)}
              className="apple-btn-primary-sm h-9 px-4 text-[13px]"
            >
              <span>View Transaction</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : undefined
      }
    >
      {row && (
        <div className="space-y-4">
          <div className="rounded-[18px] lg-well border px-4 py-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wide text-[#86868B] dark:text-[#8E8E93]">
                Amount
              </p>
              <p
                className={`text-[24px] font-semibold tracking-tight tabular-nums mt-0.5 ${
                  row.status !== 'Active'
                    ? 'line-through text-[#86868B] dark:text-[#8E8E93]'
                    : amountColorClass(row.visualKind)
                }`}
              >
                {row.sign}
                {formatCurrency(row.amount, row.currency, numFmt)}
              </p>
            </div>
            {(row.directionLabel || row.filterType) && (
              <span className="apple-badge bg-black/[0.06] dark:bg-white/[0.1] text-[#1D1D1F] dark:text-[#F5F5F7] shrink-0">
                {row.directionLabel || row.filterType}
              </span>
            )}
          </div>

          {details.length > 0 && (
            <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
              {details.map((item) => (
                <div
                  key={item.label}
                  className="px-4 py-3 flex items-start justify-between gap-4 text-[13px]"
                >
                  <span className="text-[#6E6E73] dark:text-[#98989D] shrink-0">
                    {item.label}
                  </span>
                  <span className="text-right font-medium text-[#1D1D1F] dark:text-[#F5F5F7] break-words min-w-0">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
};
