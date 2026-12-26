import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidthClass = 'sm:max-w-lg',
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 lg-backdrop"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.985 }}
            transition={{ duration: 0.19, ease: [0.16, 1, 0.3, 1] }}
            className={`relative z-10 w-full min-w-0 max-w-full ${maxWidthClass} max-h-[92vh] flex flex-col rounded-t-[28px] sm:rounded-[26px] lg-sheet border-t border-x-0 border-b-0 sm:border overflow-hidden`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <div className="w-9 h-1 rounded-full bg-[#C7C7CC] dark:bg-[#48484A]" />
            </div>

            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[#E5E5EA]/80 dark:border-[#38383A]/80 shrink-0">
              <div className="min-w-0">
                <h2 className="text-[17px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 text-[12px] text-[#6E6E73] dark:text-[#98989D] truncate">
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="h-8 w-8 rounded-full lg-well border flex items-center justify-center text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.1] transition shrink-0"
                aria-label="Close dialog"
              >
                <X className="w-4 h-4" strokeWidth={2} />
              </button>
            </div>

            <div
              className={`flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-5 pt-4 space-y-4 ${
                footer ? 'pb-4' : 'pb-[calc(2.25rem+env(safe-area-inset-bottom,0px))]'
              }`}
            >
              {children}
            </div>

            {footer && (
              <div className="px-5 py-3.5 pb-safe border-t lg-well shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
