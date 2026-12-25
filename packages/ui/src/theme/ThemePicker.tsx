import { Check } from 'lucide-react';
import clsx from 'clsx';
import { useTheme, type AccentColor, type ThemePreference } from './ThemeProvider';

// Shown as they really look, so these are fixed colours and not the current theme's.
const THEMES: { value: ThemePreference; label: string; background: string; line: string }[] = [
  { value: 'system', label: 'Match system', background: 'linear-gradient(135deg, #fafafc 50%, #0f0f14 50%)', line: '#8b8b9b' },
  { value: 'light', label: 'Light', background: '#fafafc', line: '#181820' },
  { value: 'dark', label: 'Dark', background: '#0f0f14', line: '#ebebf0' },
  { value: 'black', label: 'Black', background: '#000000', line: '#ebebf0' },
  { value: 'hacker', label: 'Hacker green', background: '#030a06', line: '#00ff80' },
];
const ACCENTS: { value: AccentColor; color: string }[] = [
  { value: 'green', color: '#10b46c' },
  { value: 'blue', color: '#3b82f6' },
  { value: 'violet', color: '#8b5cf6' },
  { value: 'rose', color: '#f43f5e' },
  { value: 'orange', color: '#f97316' },
  { value: 'teal', color: '#14b8a6' },
];

export function ThemePicker() {
  const { preference, setPreference, accent, setAccent } = useTheme();
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {THEMES.map((t) => (
          <button
            key={t.value}
            onClick={() => setPreference(t.value)}
            aria-pressed={preference === t.value}
            className={clsx('rounded-xl border p-1.5 text-xs', preference === t.value ? 'border-primary text-foreground' : 'border-border text-muted')}
          >
            <span className="mb-1.5 flex h-10 flex-col justify-center gap-1 rounded-lg px-2.5" style={{ background: t.background }}>
              <span className="h-1 w-3/4 rounded-full" style={{ background: t.line }} />
              <span className="h-1 w-1/2 rounded-full opacity-50" style={{ background: t.line }} />
            </span>
            {t.label}
          </button>
        ))}
      </div>
      {preference !== 'hacker' && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted">Main colour</p>
          <div className="flex gap-2">
            {ACCENTS.map((a) => (
              <button
                key={a.value}
                onClick={() => setAccent(a.value)}
                aria-label={a.value}
                aria-pressed={accent === a.value}
                title={a.value}
                className="flex h-7 w-7 items-center justify-center rounded-full text-white"
                style={{ background: a.color }}
              >
                {accent === a.value && <Check size={14} />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
