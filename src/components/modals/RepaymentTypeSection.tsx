import React from 'react';
import {
  AppSettings,
  CurrencyCode,
  PeopleEMIMethod,
  PeopleRepaymentType,
} from '../../types/finance';
import { formatCurrency } from '../../utils/calculations';

interface EMIPreviewCalc {
  installmentCount: number;
  monthlyInstallmentAmount: number;
  finalInstallmentAmount: number;
}

interface RepaymentTypeSectionProps {
  repaymentType: PeopleRepaymentType;
  onRepaymentTypeChange: (next: PeopleRepaymentType) => void;
  currency: CurrencyCode;
  numberFormat: AppSettings['numberFormat'];
  emiMethod: PeopleEMIMethod;
  onEmiMethodChange: (next: PeopleEMIMethod) => void;
  emiInstallmentCount: string;
  onEmiInstallmentCountChange: (next: string) => void;
  emiMonthlyAmount: string;
  onEmiMonthlyAmountChange: (next: string) => void;
  monthlyInterestRate: string;
  onMonthlyInterestRateChange: (next: string) => void;
  firstPaymentDate: string;
  onFirstPaymentDateChange: (next: string) => void;
  emiPreview: { calc: EMIPreviewCalc | null; err: string };
  interestPreview: number;
}

export const RepaymentTypeSection: React.FC<RepaymentTypeSectionProps> = ({
  repaymentType,
  onRepaymentTypeChange,
  currency,
  numberFormat,
  emiMethod,
  onEmiMethodChange,
  emiInstallmentCount,
  onEmiInstallmentCountChange,
  emiMonthlyAmount,
  onEmiMonthlyAmountChange,
  monthlyInterestRate,
  onMonthlyInterestRateChange,
  firstPaymentDate,
  onFirstPaymentDateChange,
  emiPreview,
  interestPreview,
}) => {
  const options: PeopleRepaymentType[] = ['One-time', 'EMI', 'Interest'];

  return (
    <div className="space-y-3 min-w-0">
      <div>
        <label className="apple-label">Repayment Type</label>
        <div className="grid grid-cols-3 gap-1 p-1 rounded-full lg-well border">
          {options.map((opt) => {
            const active = repaymentType === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => onRepaymentTypeChange(opt)}
                className={`h-8 rounded-full text-[13px] font-medium transition ${
                  active
                    ? 'bg-white/95 dark:bg-white/[0.14] text-[#007AFF] dark:text-[#0A84FF] shadow-[0_1px_3px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      </div>

      {repaymentType === 'EMI' && (
        <div className="rounded-[16px] lg-well border p-3.5 space-y-3">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-full lg-well border">
            <button
              type="button"
              onClick={() => onEmiMethodChange('fixed_count')}
              className={`h-7 px-2 rounded-full text-[12px] font-medium transition ${
                emiMethod === 'fixed_count'
                  ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                  : 'text-[#6E6E73] dark:text-[#98989D]'
              }`}
            >
              Fixed Months
            </button>
            <button
              type="button"
              onClick={() => onEmiMethodChange('fixed_monthly')}
              className={`h-7 px-2 rounded-full text-[12px] font-medium transition ${
                emiMethod === 'fixed_monthly'
                  ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                  : 'text-[#6E6E73] dark:text-[#98989D]'
              }`}
            >
              Fixed EMI Amount
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {emiMethod === 'fixed_count' ? (
              <div className="min-w-0">
                <label className="apple-label">Months *</label>
                <input
                  type="number"
                  min="1"
                  max="240"
                  step="1"
                  value={emiInstallmentCount}
                  onChange={(e) => onEmiInstallmentCountChange(e.target.value)}
                  className="apple-input tabular-nums"
                />
              </div>
            ) : (
              <div className="min-w-0">
                <label className="apple-label">Monthly EMI ({currency}) *</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={emiMonthlyAmount}
                  onChange={(e) => onEmiMonthlyAmountChange(e.target.value)}
                  placeholder="e.g., 500"
                  className="apple-input tabular-nums"
                />
              </div>
            )}

            <div className="min-w-0">
              <label className="apple-label">First EMI Date *</label>
              <input
                type="date"
                value={firstPaymentDate}
                onChange={(e) => onFirstPaymentDateChange(e.target.value)}
                className="apple-input"
              />
            </div>
          </div>

          {emiPreview.err && (
            <p className="text-[12px] text-[#FF3B30] dark:text-[#FF453A]">{emiPreview.err}</p>
          )}

          {emiPreview.calc && (
            <div className="rounded-[12px] lg-well border p-2.5 grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">Installments</p>
                <p className="text-[13px] font-semibold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7] mt-0.5">
                  {emiPreview.calc.installmentCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">Monthly EMI</p>
                <p className="text-[13px] font-semibold tabular-nums text-[#007AFF] dark:text-[#0A84FF] mt-0.5">
                  {formatCurrency(emiPreview.calc.monthlyInstallmentAmount, currency, numberFormat)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">Final EMI</p>
                <p className="text-[13px] font-semibold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7] mt-0.5">
                  {formatCurrency(emiPreview.calc.finalInstallmentAmount, currency, numberFormat)}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {repaymentType === 'Interest' && (
        <div className="rounded-[16px] lg-well border p-3.5 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="apple-label">Monthly Interest % *</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={monthlyInterestRate}
                onChange={(e) => onMonthlyInterestRateChange(e.target.value)}
                placeholder="e.g., 2"
                className="apple-input tabular-nums"
              />
            </div>
            <div className="min-w-0">
              <label className="apple-label">First Payment Date *</label>
              <input
                type="date"
                value={firstPaymentDate}
                onChange={(e) => onFirstPaymentDateChange(e.target.value)}
                className="apple-input"
              />
            </div>
          </div>

          <div className="rounded-[12px] lg-well border px-3 py-2.5 flex items-center justify-between gap-3">
            <span className="text-[12px] text-[#6E6E73] dark:text-[#98989D]">
              Est. monthly interest
            </span>
            <span className="text-[14px] font-semibold text-[#007AFF] dark:text-[#0A84FF] tabular-nums">
              {formatCurrency(interestPreview, currency, numberFormat)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
