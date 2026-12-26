import React from 'react';
import { CustomFieldDefinition, CustomFieldEntity } from '../../types/finance';
import { getTodayISO } from '../../utils/calculations';

interface CustomFieldsRendererProps {
  entity: CustomFieldEntity;
  definitions: CustomFieldDefinition[];
  values: Record<string, string | number | boolean>;
  onChange: (nextValues: Record<string, string | number | boolean>) => void;
}

export const CustomFieldsRenderer: React.FC<CustomFieldsRendererProps> = ({
  entity,
  definitions,
  values,
  onChange,
}) => {
  const fields = definitions
    .filter((f) => f.entity === entity && !f.archived && f.visible)
    .sort((a, b) => a.order - b.order);

  if (fields.length === 0) return null;

  const setVal = (key: string, val: string | number | boolean) => {
    onChange({ ...values, [key]: val });
  };

  return (
    <div className="pt-4 border-t border-[#E5E5EA] dark:border-[#38383A] space-y-3">
      <p className="text-[12px] font-medium uppercase tracking-wider text-[#86868B] dark:text-[#8E8E93]">
        Custom Fields
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {fields.map((field, idx) => {
          const val = values[field.key];

          return (
            <div
              key={`${field.id || 'cf'}-${idx}`}
              className={`min-w-0 ${field.fieldType === 'Long text' ? 'sm:col-span-2' : ''}`}
            >
              <label className="apple-label">
                {field.label}
                {field.required && <span className="text-[#FF3B30] ml-1">*</span>}
              </label>

              {field.fieldType === 'Short text' && (
                <input
                  type="text"
                  required={field.required}
                  value={String(val ?? '')}
                  onChange={(e) => setVal(field.key, e.target.value)}
                  className="apple-input"
                />
              )}

              {field.fieldType === 'Long text' && (
                <textarea
                  rows={2}
                  required={field.required}
                  value={String(val ?? '')}
                  onChange={(e) => setVal(field.key, e.target.value)}
                  className="apple-textarea"
                />
              )}

              {(field.fieldType === 'Number' || field.fieldType === 'Currency') && (
                <input
                  type="number"
                  step="any"
                  required={field.required}
                  value={val === undefined || val === null ? '' : String(val)}
                  onChange={(e) => setVal(field.key, e.target.value === '' ? '' : Number(e.target.value))}
                  className="apple-input tabular-nums"
                />
              )}

              {field.fieldType === 'Date' && (
                <input
                  type="date"
                  required={field.required}
                  max={getTodayISO()}
                  value={String(val ?? '')}
                  onChange={(e) => {
                    const next = e.target.value;
                    const today = getTodayISO();
                    setVal(field.key, next && next > today ? today : next);
                  }}
                  className="apple-input"
                />
              )}

              {field.fieldType === 'Dropdown' && (
                <select
                  required={field.required}
                  value={String(val ?? '')}
                  onChange={(e) => setVal(field.key, e.target.value)}
                  className="apple-input"
                >
                  <option value="">Select {field.label}</option>
                  {field.options.map((opt, oIdx) => (
                    <option key={`${opt}-${oIdx}`} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              )}

              {field.fieldType === 'Checkbox' && (
                <label className="inline-flex items-center gap-2.5 min-h-[40px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) => setVal(field.key, e.target.checked)}
                    className="h-4 w-4 rounded accent-[#007AFF]"
                  />
                  <span className="text-[14px] text-[#1D1D1F] dark:text-[#F5F5F7]">Enabled</span>
                </label>
              )}

              {field.fieldType === 'Yes/No' && (
                <select
                  required={field.required}
                  value={String(val ?? '')}
                  onChange={(e) => setVal(field.key, e.target.value)}
                  className="apple-input"
                >
                  <option value="">Select</option>
                  <option value="Yes">Yes</option>
                  <option value="No">No</option>
                </select>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
