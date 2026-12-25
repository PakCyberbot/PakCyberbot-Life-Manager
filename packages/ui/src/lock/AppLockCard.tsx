import { useEffect, useState } from 'react';
import { hasBiometrics, MIN_PIN_LENGTH, showToast, useLockStore } from '@life-manager/core';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select } from '../components/ui/FormControls';
import { Switch } from '../components/ui/Switch';

export function AppLockCard() {
  const { enabled, after, biometric, change, turnOff, lock } = useLockStore();
  const [canScan, setCanScan] = useState(false);
  const [dialog, setDialog] = useState<'set' | 'off' | null>(null);
  useEffect(() => {
    void hasBiometrics().then(setCanScan);
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>App lock</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm">
            Ask for a PIN
            <span className="block text-xs text-muted">On this device only. It keeps people out of the app; it doesn't encrypt your data file.</span>
          </p>
          <Switch checked={enabled} onChange={(on) => setDialog(on ? 'set' : 'off')} label="App lock" />
        </div>
        {enabled && (
          <>
            {canScan && (
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm">
                  Fingerprint or face
                  <span className="block text-xs text-muted">Your phone's own screen lock opens the app too.</span>
                </p>
                <Switch checked={biometric} onChange={(on) => change({ biometric: on })} label="Fingerprint or face" />
              </div>
            )}
            <Field label="Lock after">
              <Select value={after} onChange={(e) => change({ after: Number(e.target.value) })}>
                <option value={0}>As soon as I leave it</option>
                <option value={1}>1 minute away</option>
                <option value={5}>5 minutes away</option>
                <option value={15}>15 minutes away</option>
                <option value={60}>1 hour away</option>
              </Select>
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setDialog('set')}>
                Change PIN
              </Button>
              <Button size="sm" variant="outline" onClick={lock}>
                Lock now
              </Button>
            </div>
          </>
        )}
      </CardContent>
      {dialog === 'set' && <SetPinDialog changing={enabled} onClose={() => setDialog(null)} />}
      {dialog === 'off' && (
        <CheckPinDialog
          onClose={() => setDialog(null)}
          onRight={() => {
            turnOff();
            showToast('App lock is off.');
          }}
        />
      )}
    </Card>
  );
}

function SetPinDialog({ changing, onClose }: { changing: boolean; onClose: () => void }) {
  const { setPin, tryPin } = useLockStore();
  const [current, setCurrent] = useState('');
  const [pin, setPinText] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');

  const save = async () => {
    if (pin.length < MIN_PIN_LENGTH) return setError(`Use at least ${MIN_PIN_LENGTH} characters.`);
    if (pin !== again) return setError("The two don't match.");
    setBusy(true);
    if (changing && !(await tryPin(current))) {
      setBusy(false);
      return setError('Your current PIN is not right, or you need to wait after too many tries.');
    }
    setCode(await setPin(pin));
  };

  if (code)
    return (
      <Dialog open onClose={onClose} title="Write this code down" savesAsYouGo>
        <div className="space-y-4">
          <p className="text-sm">If you forget your PIN, this code is the way back in. It isn't shown again.</p>
          <p className="select-all rounded-xl bg-background py-4 text-center font-mono text-xl tracking-wider">{code}</p>
          <div className="flex justify-end">
            <Button onClick={onClose}>I wrote it down</Button>
          </div>
        </div>
      </Dialog>
    );

  return (
    <Dialog open onClose={onClose} title={changing ? 'Change PIN' : 'Set a PIN'} savesAsYouGo>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {changing && (
          <Field label="Current PIN">
            <Input type="password" autoComplete="off" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
        )}
        <Field label="New PIN or password">
          <Input type="password" autoComplete="new-password" autoFocus={!changing} value={pin} onChange={(e) => setPinText(e.target.value)} />
        </Field>
        <Field label="Again">
          <Input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
        </Field>
        {error && <p className="text-sm text-red-500">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !pin || !again}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CheckPinDialog({ onClose, onRight }: { onClose: () => void; onRight: () => void }) {
  const tryPin = useLockStore((s) => s.tryPin);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    if (await tryPin(pin)) {
      onRight();
      return onClose();
    }
    setBusy(false);
    setError('That is not right, or you need to wait after too many tries.');
  };
  return (
    <Dialog open onClose={onClose} title="Turn the lock off" savesAsYouGo>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void check();
        }}
      >
        <Field label="Your PIN">
          <Input type="password" autoComplete="off" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} />
        </Field>
        {error && <p className="text-sm text-red-500">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !pin}>
            Turn off
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
