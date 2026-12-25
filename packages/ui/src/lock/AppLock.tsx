import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Fingerprint, Lock } from 'lucide-react';
import { hasBiometrics, useLockStore } from '@life-manager/core';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/FormControls';

/** Covers the app until it's unlocked. Nothing behind it is even loaded before the first unlock;
 * after that it's only hidden, so a half-written form is still there. */
export function AppLock({ children }: { children: ReactNode }) {
  const { enabled, locked } = useLockStore();
  const opened = useRef(false);
  if (!locked) opened.current = true;
  useLockWhenAway(enabled);
  return (
    <>
      {opened.current && (
        <div className={locked ? 'invisible' : undefined} style={{ display: 'contents' }} {...(locked ? { inert: '' } : {})}>
          {children}
        </div>
      )}
      {locked && <LockScreen />}
    </>
  );
}

function useLockWhenAway(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const { lock } = useLockStore.getState();
    let lastUsed = Date.now();
    const away = () => Date.now() - lastUsed >= useLockStore.getState().after * 60_000;
    const used = () => {
      // A computer that slept wakes up with the timer below not having run yet.
      if (useLockStore.getState().after > 0 && away()) lock();
      lastUsed = Date.now();
    };
    const visibility = () => {
      if (document.hidden) {
        lastUsed = Date.now();
        if (useLockStore.getState().after === 0) lock();
      } else used();
    };
    const timer = setInterval(() => {
      if (useLockStore.getState().after > 0 && away()) lock();
    }, 5000);
    const inputs = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove'] as const;
    for (const name of inputs) window.addEventListener(name, used, { capture: true, passive: true });
    document.addEventListener('visibilitychange', visibility);
    return () => {
      clearInterval(timer);
      for (const name of inputs) window.removeEventListener(name, used, { capture: true });
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [enabled]);
}

function LockScreen() {
  const { biometric, waitUntil, tryPin, tryRecovery, tryBiometrics } = useLockStore();
  const [text, setText] = useState('');
  const [forgot, setForgot] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [canScan, setCanScan] = useState(false);
  const [now, setNow] = useState(Date.now());
  const screen = useRef<HTMLDivElement>(null);
  const wait = Math.ceil((waitUntil - now) / 1000);

  useEffect(() => {
    if (!biometric) return;
    const gone = new AbortController();
    void hasBiometrics().then((yes) => {
      setCanScan(yes);
      if (!yes) return;
      if (!document.hidden) return void tryBiometrics();
      // Locked on the way out: ask once on the way back in. Only once, as the phone's own PIN page
      // also hides the app, and cancelling it would ask again forever.
      document.addEventListener('visibilitychange', () => void tryBiometrics(), { once: true, signal: gone.signal });
    });
    return () => gone.abort();
  }, [biometric, tryBiometrics]);

  useEffect(() => {
    if (waitUntil <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [waitUntil]);

  // The hidden app's shortcuts (search, quick add) listen on the window.
  useEffect(() => {
    const block = (e: KeyboardEvent) => {
      if (e.target instanceof Node && screen.current?.contains(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) return;
      if ((e.ctrlKey || e.metaKey) && 'acvx'.includes(e.key.toLowerCase())) return;
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', block, true);
    return () => window.removeEventListener('keydown', block, true);
  }, []);

  const submit = async () => {
    if (!text || busy || wait > 0) return;
    setBusy(true);
    const ok = await (forgot ? tryRecovery(text) : tryPin(text));
    if (ok) return;
    setBusy(false);
    setText('');
    setNow(Date.now());
    setError(forgot ? 'That code is not right.' : 'Wrong PIN.');
  };

  return (
    <div ref={screen} role="dialog" aria-modal="true" aria-label="Locked" className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-background px-6 text-foreground">
      <form
        className="w-full max-w-xs space-y-4 text-center"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Lock size={28} className="mx-auto text-primary" />
        <h1 className="text-lg font-semibold">{forgot ? 'Enter your recovery code' : 'Enter your PIN'}</h1>
        <Input
          key={String(forgot)}
          autoFocus={!biometric}
          type={forgot ? 'text' : 'password'}
          inputMode={forgot ? 'text' : undefined}
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={forgot ? 'Recovery code' : 'PIN'}
          className="text-center !text-lg"
        />
        <p role="alert" className="min-h-5 text-sm text-red-500">
          {wait > 0 ? `Too many tries. Wait ${wait < 60 ? `${wait} seconds` : `${Math.ceil(wait / 60)} minutes`}.` : error}
        </p>
        <Button type="submit" className="w-full justify-center" disabled={!text || busy || wait > 0}>
          {forgot ? 'Turn the lock off' : 'Unlock'}
        </Button>
        {canScan && !forgot && (
          <Button type="button" variant="outline" className="w-full justify-center" onClick={() => void tryBiometrics()}>
            <Fingerprint size={16} /> Use fingerprint
          </Button>
        )}
        <button
          type="button"
          className="p-2 text-sm text-muted hover:text-foreground"
          onClick={() => {
            setForgot(!forgot);
            setText('');
            setError('');
          }}
        >
          {forgot ? 'Back to PIN' : 'Forgot your PIN?'}
        </button>
      </form>
    </div>
  );
}
