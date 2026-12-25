import { useEffect, useState } from 'react';
import { addSampleData, getApi, showToast, useSettingsStore } from '@life-manager/core';
import { TOGGLEABLE_SECTIONS, type ToggleableSectionId } from '@life-manager/shared';
import { SECTIONS } from '../../sections';
import { ThemePicker } from '../../theme/ThemePicker';
import { DriveSyncCard } from '../settings/DriveSyncCard';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Field, Input } from '../ui/FormControls';
import { Switch } from '../ui/Switch';

const TITLES = ['Welcome', 'What do you want to use?', 'Bring in your data'];

/** First-run setup. Only for an install with nothing in it, so people who already use the app never
 * see it after an update. */
export function Welcome({ sections = TOGGLEABLE_SECTIONS, onOpenSettings }: { sections?: readonly ToggleableSectionId[]; onOpenSettings: () => void }) {
  const { loaded, prefs, setPref, currency, setCurrency, enabledSections, setSectionEnabled } = useSettingsStore();
  const [empty, setEmpty] = useState(false);
  const [step, setStep] = useState(0);
  const [currencyDraft, setCurrencyDraft] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!loaded || prefs.welcomed) return;
    void Promise.all((['goals', 'tasks', 'events', 'savingsEntries', 'books'] as const).map((t) => getApi().db.list(t))).then((lists) => {
      if (lists.every((l) => l.length === 0)) setEmpty(true);
      else void setPref('welcomed', true);
    });
  }, [loaded, prefs.welcomed, setPref]);

  if (!loaded || prefs.welcomed || !empty) return null;
  const finish = () => void setPref('welcomed', true);

  return (
    <Dialog open savesAsYouGo onClose={finish} title={TITLES[step]}>
      <div className="space-y-5">
        {step === 0 && (
          <>
            <p className="text-sm text-muted">Your goals, calendar, money and reading in one place, stored on this device. Pick a look to start with.</p>
            <ThemePicker />
            <Field label="Currency code">
              <Input
                value={currencyDraft ?? currency}
                maxLength={3}
                className="!w-24 uppercase"
                onChange={(e) => setCurrencyDraft(e.target.value.toUpperCase())}
                onBlur={() => currencyDraft && currencyDraft.length === 3 && void setCurrency(currencyDraft)}
              />
            </Field>
          </>
        )}
        {step === 1 && (
          <>
            <p className="text-sm text-muted">Hide what you don't need. You can switch it back on in Settings.</p>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {sections.map((id) => {
                const { label, icon: Icon, text } = SECTIONS[id];
                return (
                  <div key={id} className="flex items-center gap-2.5 rounded-lg bg-background px-3 py-2 text-sm">
                    <Icon size={16} className={text} />
                    <span className="flex-1">{label}</span>
                    <Switch checked={enabledSections[id] !== false} onChange={(on) => void setSectionEnabled(id, on)} label={label} />
                  </div>
                );
              })}
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <p className="text-sm text-muted">Already use this app somewhere else? Connect Google Drive and your data comes across.</p>
            <DriveSyncCard />
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-background p-3.5 text-sm">
              <span className="text-muted">AI features need a provider, set up in Settings.</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  finish();
                  onOpenSettings();
                }}
              >
                Set up AI
              </Button>
            </div>
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {step > 0 && (
            <Button variant="ghost" onClick={() => setStep(step - 1)}>
              Back
            </Button>
          )}
          <span className="mr-auto text-xs text-muted">
            {step + 1} of {TITLES.length}
          </span>
          {step < 2 ? (
            <Button onClick={() => setStep(step + 1)}>Next</Button>
          ) : (
            <>
              <Button
                variant="outline"
                disabled={adding}
                onClick={async () => {
                  setAdding(true);
                  await addSampleData();
                  finish();
                  showToast('Sample data added. Remove it any time in Settings, under Backups.');
                }}
              >
                Try with sample data
              </Button>
              <Button onClick={finish}>Start</Button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
