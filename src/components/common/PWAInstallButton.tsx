import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { BrandName } from './BrandLogo';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="w-full apple-btn-primary-sm"
      >
        <Download className="w-4 h-4" />
        <span>{compact ? 'Install' : 'Install App'}</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowIOSGuide(true)}
        className="w-full apple-btn-secondary-sm"
      >
        <Smartphone className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />
        <span>{isIOS ? 'Add to iPhone' : 'Install Guide'}</span>
      </button>

      {showIOSGuide &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center lg-backdrop p-0 sm:p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-[28px] sm:rounded-[26px] lg-sheet border-t border-x-0 border-b-0 sm:border p-6 pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-9 h-1 rounded-full bg-[#C7C7CC] dark:bg-[#48484A] mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-[17px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] flex items-baseline gap-1.5">
                <span>Install</span>
                <BrandName size="md" />
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="h-8 w-8 rounded-full lg-well border flex items-center justify-center text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.1] transition"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-2 text-[14px] text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
              Install FinLens on your Home Screen for a full-screen, offline-ready experience.
            </p>
            <ol className="mt-5 space-y-3.5 text-[14px] text-[#1D1D1F] dark:text-[#F5F5F7]">
              <li className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#007AFF]/12 dark:bg-[#0A84FF]/18 text-[12px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                  1
                </span>
                <span>
                  On iPhone or iPad, open this page in <strong>Safari</strong> and tap the{' '}
                  <Share className="inline w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />{' '}
                  <strong>Share</strong> button.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#007AFF]/12 dark:bg-[#0A84FF]/18 text-[12px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                  2
                </span>
                <span>
                  Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#007AFF]/12 dark:bg-[#0A84FF]/18 text-[12px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                  3
                </span>
                <span>
                  On desktop Chrome or Edge, click the <strong>Install</strong> icon in the address bar.
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-6 w-full apple-btn-primary"
            >
              Got it
            </button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
