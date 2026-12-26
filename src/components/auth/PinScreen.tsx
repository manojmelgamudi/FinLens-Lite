import React, { useEffect, useState } from 'react';
import { AlertTriangle, Delete, LockKeyhole, RefreshCw, ShieldAlert } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { BrandLogo, BrandName } from '../common/BrandLogo';

export const PinScreen: React.FC = () => {
  const { authStatus, refreshAuthStatus, setupPin, verifyPin } = useFinance();

  const backendReady = authStatus ? authStatus.backendConfigured : true;
  const isSetupMode = authStatus ? authStatus.backendConfigured && !authStatus.pinConfigured : false;
  const targetLength = authStatus?.pinConfigured && authStatus?.pinLength ? authStatus.pinLength : 4;

  const [step, setStep] = useState<'create' | 'confirm'>('create');
  const [pin, setPin] = useState('');
  const [firstPin, setFirstPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<number>(authStatus?.lockedUntil || 0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (authStatus?.lockedUntil) {
      setLockedUntil(authStatus.lockedUntil);
    }
  }, [authStatus?.lockedUntil]);

  useEffect(() => {
    if (lockedUntil <= Date.now()) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [lockedUntil]);

  const isLocked = lockedUntil > nowMs;
  const lockSecondsLeft = isLocked ? Math.ceil((lockedUntil - nowMs) / 1000) : 0;
  const keypadDisabled = submitting || isLocked || !backendReady;

  const handleDigit = (digit: string) => {
    if (keypadDisabled) return;
    setError(null);
    if (pin.length < targetLength) {
      setPin((prev) => prev + digit);
    }
  };

  const handleDelete = () => {
    if (keypadDisabled) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleSubmit = async (enteredPin = pin) => {
    if (keypadDisabled) return;
    if (enteredPin.length < 4) {
      setError(`Enter your ${targetLength}-digit PIN.`);
      return;
    }

    if (isSetupMode) {
      if (step === 'create') {
        setFirstPin(enteredPin);
        setPin('');
        setStep('confirm');
        return;
      }
      if (enteredPin !== firstPin) {
        setError('PINs do not match. Please try again.');
        setPin('');
        setFirstPin('');
        setStep('create');
        return;
      }
      setSubmitting(true);
      try {
        await setupPin(firstPin, enteredPin);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save PIN.');
        setPin('');
        setStep('create');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      await verifyPin(enteredPin);
    } catch (err) {
      const e = err as Error & { lockedUntil?: number };
      if (e.lockedUntil) setLockedUntil(e.lockedUntil);
      setError(e.message || 'Incorrect PIN.');
      setPin('');
    } finally {
      setSubmitting(false);
    }
  };

  // Auto-submit when reaching target length on unlock/confirm
  useEffect(() => {
    if (pin.length === targetLength && !keypadDisabled) {
      handleSubmit(pin);
    }
  }, [pin]);

  // Keyboard support on desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleDelete();
      } else if (e.key === 'Enter' && pin.length >= 4) {
        handleSubmit(pin);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pin, step, firstPin, isSetupMode, isLocked, submitting, backendReady]);

  const handleRetryBackend = async () => {
    setRetrying(true);
    await refreshAuthStatus();
    setRetrying(false);
  };

  const titleText = isSetupMode
    ? step === 'create'
      ? 'Create your 4-digit PIN'
      : 'Confirm your PIN'
    : 'Enter your PIN';

  const subtitleText = isSetupMode
    ? 'Your PIN is salted and hashed locally on this device. Never stored in plaintext.'
    : 'Unlock to access your financial dashboard.';

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center bg-transparent px-6 py-10 pt-safe pb-safe">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center">
          <BrandLogo size={56} />
          <h1 className="mt-4">
            <BrandName size="xl" />
          </h1>
          <p className="mt-1 text-[13px] font-normal text-[#6E6E73] dark:text-[#98989D]">
            Finance, Clearly.
          </p>

          {!backendReady && authStatus?.adminError && (
            <div className="mt-5 w-full rounded-[16px] border border-[#FF9F0A]/35 bg-[#FF9F0A]/8 p-4 text-left space-y-2.5">
              <div className="flex items-start gap-2 text-[13px] font-semibold text-[#FF9F0A]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Local Storage Unavailable</span>
              </div>
              <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
                {authStatus.adminError}
              </p>
              <button
                type="button"
                disabled={retrying}
                onClick={handleRetryBackend}
                className="apple-btn-secondary-sm"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
                <span>{retrying ? 'Checking...' : 'Retry'}</span>
              </button>
            </div>
          )}

          <div className="mt-7">
            <p className="text-[17px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
              {titleText}
            </p>
            <p className="mt-1 text-[13px] text-[#6E6E73] dark:text-[#98989D] max-w-[260px] mx-auto leading-snug">
              {subtitleText}
            </p>
          </div>

          {/* PIN Dot Indicators */}
          <div className="mt-6 flex items-center justify-center gap-4" aria-label="PIN progress">
            {Array.from({ length: targetLength }).map((_, idx) => {
              const filled = idx < pin.length;
              return (
                <div
                  key={idx}
                  className={`h-3.5 w-3.5 rounded-full transition-all duration-150 ${
                    filled
                      ? 'bg-[#007AFF] dark:bg-[#0A84FF] scale-110'
                      : 'border-[1.5px] border-[#C7C7CC] dark:border-[#48484A] bg-transparent'
                  }`}
                />
              );
            })}
          </div>

          {error && (
            <div className="mt-4 flex items-center justify-center gap-1.5 text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A]">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {isLocked && (
            <p className="mt-3 text-[12px] font-medium text-[#FF9F0A] tabular-nums">
              Locked for security. Try again in {lockSecondsLeft}s.
            </p>
          )}
        </div>

        {/* Numeric Keypad (Apple circular keys) */}
        <div className="mt-8 grid grid-cols-3 gap-x-6 gap-y-4 max-w-[300px] mx-auto justify-items-center">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={keypadDisabled}
              onClick={() => handleDigit(digit)}
              className="h-[74px] w-[74px] rounded-full lg-key text-[28px] font-normal text-[#1D1D1F] dark:text-[#F5F5F7] active:scale-95 transition tabular-nums disabled:opacity-35 flex items-center justify-center"
            >
              {digit}
            </button>
          ))}

          <div aria-hidden="true" />

          <button
            type="button"
            disabled={keypadDisabled}
            onClick={() => handleDigit('0')}
            className="h-[74px] w-[74px] rounded-full lg-key text-[28px] font-normal text-[#1D1D1F] dark:text-[#F5F5F7] active:scale-95 transition tabular-nums disabled:opacity-35 flex items-center justify-center"
          >
            0
          </button>

          <button
            type="button"
            disabled={keypadDisabled || pin.length === 0}
            onClick={handleDelete}
            className="h-[74px] w-[74px] rounded-full flex items-center justify-center text-[#6E6E73] dark:text-[#98989D] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] active:scale-95 transition disabled:opacity-30"
            aria-label="Delete digit"
          >
            <Delete className="w-[26px] h-[26px]" strokeWidth={1.75} />
          </button>
        </div>

        <button
          type="button"
          disabled={keypadDisabled || pin.length < 4}
          onClick={() => handleSubmit(pin)}
          className="mt-7 w-full apple-btn-primary h-12 text-[15px] disabled:opacity-35"
        >
          <LockKeyhole className="w-4 h-4" />
          <span>{submitting ? 'Verifying...' : isSetupMode ? (step === 'create' ? 'Continue' : 'Save & Unlock') : 'Unlock'}</span>
        </button>
      </div>
    </div>
  );
};
