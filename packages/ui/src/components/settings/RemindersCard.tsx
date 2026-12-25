import { useEffect, useState } from 'react';
import { getApi, showToast, useSettingsStore, type DeviceSettings, type ReminderSwitches } from '@life-manager/core';
import { REMINDER_KINDS } from '@life-manager/shared';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { Select } from '../ui/FormControls';
import { Switch } from '../ui/Switch';

/** Which reminders this kind of device shows. `beforeEnable` asks for permission where that's needed. */
export function RemindersCard({ platform, beforeEnable }: { platform: 'desktop' | 'mobile'; beforeEnable?: () => Promise<boolean> }) {
  const key = platform === 'desktop' ? 'remindersDesktop' : 'remindersMobile';
  const on = useSettingsStore((s) => s.prefs[key]);
  const hour = useSettingsStore((s) => s.prefs.reminderHour);
  const enabled = useSettingsStore((s) => s.enabledSections);
  const setPref = useSettingsStore((s) => s.setPref);
  const [device, setDevice] = useState<DeviceSettings | null>(null);

  useEffect(() => {
    void getApi().system.getDeviceSettings().then(setDevice);
  }, []);

  const toggle = async (next: ReminderSwitches, turningOn: boolean) => {
    if (turningOn && beforeEnable && !(await beforeEnable())) {
      showToast("Notifications are blocked. Allow them for this app in Android's settings, then try again.", { tone: 'error' });
      return;
    }
    await setPref(key, next);
  };
  const changeDevice = async (patch: Partial<DeviceSettings>) => setDevice(await getApi().system.setDeviceSettings(patch));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reminders</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted">
          Notifications on {platform === 'desktop' ? 'your computers' : 'your phone'}. {platform === 'desktop' ? 'Your phone' : 'Your computer'} has its own choices.
        </p>
        <div className="space-y-3">
          {REMINDER_KINDS.filter((k) => enabled[k.section] !== false).map((k) => (
            <Row key={k.id} label={k.label} hint={k.hint} checked={on[k.id]} onChange={(v) => void toggle({ ...on, [k.id]: v }, v)} />
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
          <p className="text-sm">Morning reminders come at</p>
          <div className="w-28 shrink-0">
            <Select value={hour} onChange={(e) => void setPref('reminderHour', Number(e.target.value))} aria-label="Morning reminder time">
              {[5, 6, 7, 8, 9, 10, 11, 12].map((h) => (
                <option key={h} value={h}>
                  {new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                </option>
              ))}
            </Select>
          </div>
        </div>
        {device && (
          <div className="space-y-3 border-t border-border pt-4">
            <Row
              label="Keep running when I close the window"
              hint="Stays in the tray next to the clock, so reminders still arrive. Without this they only come while the app is open."
              checked={device.closeToTray}
              onChange={(v) => void changeDevice({ closeToTray: v })}
            />
            <Row label="Start with Windows" hint="Opens quietly in the tray if the option above is on." checked={device.startWithWindows} onChange={(v) => void changeDevice({ startWithWindows: v })} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Row({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}
