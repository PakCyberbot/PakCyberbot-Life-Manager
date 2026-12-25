import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, ThemePicker, SampleDataCard, sectionMeta, Switch, Button, Field, Select, Textarea, BackupCard, DriveSyncCard, TrashCard } from '@life-manager/ui';
import { getApi, useCalendarStore, useSettingsStore, useTimeTableStore } from '@life-manager/core';
import type { ClockStyle, ClockTimeFormat } from '@life-manager/core';
import { Bell, ExternalLink } from 'lucide-react';
import { SectionHeader } from '../components/SectionHeader';
import { MOBILE_SECTIONS, type MobileScreenId } from '../navigation';
import {
  cancelTimeTableNotifications,
  scheduleTimeTableNotifications,
  TIME_TABLE_NOTIFICATIONS_SETTING_KEY,
} from '../notifications/timeTableNotifications';
import {
  cancelCalendarNotifications,
  scheduleCalendarNotifications,
  CALENDAR_NOTIFICATIONS_SETTING_KEY,
} from '../notifications/calendarNotifications';

export function MobileSettingsScreen({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  return (
    <div>
      <SectionHeader title="Settings" onBack={() => onNavigate('more')} />
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Appearance</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ThemePicker />
            <PrivacyField />
            <ClockStyleField />
          </CardContent>
        </Card>

        <BottomBarCard />
        <TimeTableNotificationsCard />
        <CalendarNotificationsCard />
        <BlogDigestPromptCard />
        <SampleDataCard />
        <BackupCard />
        <DriveSyncCard />
        <TrashCard />
        <HelpCard />
      </div>
    </div>
  );
}

function PrivacyField() {
  const { prefs, setPref } = useSettingsStore();
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-sm">
        Privacy mode
        <span className="block text-xs text-muted">Covers money and health numbers.</span>
      </p>
      <Switch checked={prefs.privacyMode} onChange={(on) => void setPref('privacyMode', on)} label="Privacy mode" />
    </div>
  );
}

const MAX_TABS = 3;

function BottomBarCard() {
  const { prefs, setPref, enabledSections } = useSettingsStore();
  const chosen = prefs.mobileTabs;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bottom bar</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted">Pick up to {MAX_TABS} sections to keep between Today and More.</p>
        <div className="flex flex-wrap gap-2">
          {MOBILE_SECTIONS.filter((id) => enabledSections[id] !== false).map((id) => {
            const { label, icon: Icon } = sectionMeta(id);
            const on = chosen.includes(id);
            return (
              <button
                key={id}
                aria-pressed={on}
                disabled={!on && chosen.length >= MAX_TABS}
                onClick={() => void setPref('mobileTabs', on ? chosen.filter((c) => c !== id) : [...chosen, id])}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-medium disabled:opacity-40 ${on ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted'}`}
              >
                <Icon size={14} /> {label}
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

// Mobile genuinely runs its own blog-digest AI call (refreshing an existing blog category from the
// phone — see mobileApi.ts's buildNews) unlike Entertainment/Earning Ways/Food, which stay fully
// desktop-only, so this is editable here too (synced the same as any other DB-backed setting —
// setting it from either platform affects both, since it's the same row).
function BlogDigestPromptCard() {
  const [prompt, setPrompt] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    getApi()
      .settings.get('blogDigestPrompt')
      .then((value) => {
        setPrompt(value ?? '');
        setLoaded(true);
      });
  }, []);

  const save = () => getApi().settings.set('blogDigestPrompt', prompt.trim());

  if (!loaded) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Blog digest prompt</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted">
          Prepended to the AI prompt used when refreshing a blog/website category — steer what counts as worth
          surfacing, e.g. "only security/AI posts, skip announcements."
        </p>
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onBlur={save}
          placeholder="e.g. Only cybersecurity and AI research — skip marketing and hiring posts."
          rows={3}
        />
      </CardContent>
    </Card>
  );
}

function HelpCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Help &amp; feedback</CardTitle>
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted">Found a bug, or something behaving oddly? Open an issue on GitHub.</p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => getApi().system.openExternal('https://github.com/PakCyberbot/PakCyberbot-Life-Manager/issues')}
        >
          <ExternalLink size={14} /> Report
        </Button>
      </CardContent>
    </Card>
  );
}

// Same DB-backed clockStyle/clockTimeFormat settings desktop's Settings screen exposes
// (useSettingsStore, not localStorage — meant to carry over between devices via Drive sync).
// App.tsx already calls useSettingsStore().load() on boot, so this just reads/writes the
// already-loaded values.
function ClockStyleField() {
  const { clockStyle, setClockStyle, clockTimeFormat, setClockTimeFormat } = useSettingsStore();
  return (
    <>
      <Field label="Time Table clock">
        <Select value={clockStyle} onChange={(e) => setClockStyle(e.target.value as ClockStyle)}>
          <option value="classic">Classic view</option>
          <option value="liveRotating">Live Rotating Clock view</option>
        </Select>
      </Field>
      <Field label="Clock time format">
        <Select value={clockTimeFormat} onChange={(e) => setClockTimeFormat(e.target.value as ClockTimeFormat)}>
          <option value="12h">12-hour (AM/PM)</option>
          <option value="24h">24-hour (military)</option>
        </Select>
      </Field>
    </>
  );
}

function TimeTableNotificationsCard() {
  const { slots, activeTableId, fetchAll, loaded } = useTimeTableStore();
  const activeSlots = useMemo(() => slots.filter((s) => s.tableId === activeTableId), [slots, activeTableId]);
  const [enabled, setEnabled] = useState(false);
  const [settingLoaded, setSettingLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loaded) fetchAll();
    getApi()
      .settings.get(TIME_TABLE_NOTIFICATIONS_SETTING_KEY)
      .then((value) => {
        setEnabled(value === 'on');
        setSettingLoaded(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async (next: boolean) => {
    setBusy(true);
    setError(null);
    if (next) {
      const granted = await scheduleTimeTableNotifications(activeSlots);
      if (!granted) {
        setError('Notification permission was denied — enable it for this app in Android Settings, then try again.');
        setBusy(false);
        return;
      }
    } else {
      await cancelTimeTableNotifications();
    }
    await getApi().settings.set(TIME_TABLE_NOTIFICATIONS_SETTING_KEY, next ? 'on' : 'off');
    setEnabled(next);
    setBusy(false);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bell size={15} className="text-muted" />
          Time Table reminders
        </CardTitle>
        {settingLoaded && <Switch checked={enabled} onChange={toggle} label="Time Table reminders" />}
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-sm text-muted">
          Get a notification right when a Time Table slot starts, every week it repeats — same schedule as the Clock
          view on your Dashboard.
        </p>
        {activeSlots.length === 0 && (
          <p className="text-xs text-muted">No Time Table slots on this device yet — nothing to schedule until some sync over.</p>
        )}
        {error && <p className="text-xs text-red-500">{error}</p>}
        {busy && <p className="text-xs text-muted">Updating…</p>}
      </CardContent>
    </Card>
  );
}

function CalendarNotificationsCard() {
  const { events, fetchEvents, loaded } = useCalendarStore();
  const [enabled, setEnabled] = useState(false);
  const [settingLoaded, setSettingLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loaded) fetchEvents();
    getApi()
      .settings.get(CALENDAR_NOTIFICATIONS_SETTING_KEY)
      .then((value) => {
        setEnabled(value === 'on');
        setSettingLoaded(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async (next: boolean) => {
    setBusy(true);
    setError(null);
    if (next) {
      const granted = await scheduleCalendarNotifications(events);
      if (!granted) {
        setError('Notification permission was denied — enable it for this app in Android Settings, then try again.');
        setBusy(false);
        return;
      }
    } else {
      await cancelCalendarNotifications();
    }
    await getApi().settings.set(CALENDAR_NOTIFICATIONS_SETTING_KEY, next ? 'on' : 'off');
    setEnabled(next);
    setBusy(false);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bell size={15} className="text-muted" />
          Calendar reminders
        </CardTitle>
        {settingLoaded && <Switch checked={enabled} onChange={toggle} label="Calendar reminders" />}
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-sm text-muted">
          A reminder 1 day before each event, and a small beep + vibration right when it starts.
        </p>
        {events.length === 0 && (
          <p className="text-xs text-muted">No Calendar events on this device yet — nothing to schedule until some sync over.</p>
        )}
        {error && <p className="text-xs text-red-500">{error}</p>}
        {busy && <p className="text-xs text-muted">Updating…</p>}
      </CardContent>
    </Card>
  );
}

