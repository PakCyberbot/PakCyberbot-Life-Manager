import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, EyeOff, Moon, Plus, RefreshCw, Search, Sparkles, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { useQuickAddStore, useSettingsStore, useSyncStore } from '@life-manager/core';
import { TOGGLEABLE_SECTIONS } from '@life-manager/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { sectionMeta } from '../../sections';
import type { ScreenId } from '../../navigation';
import { searchEntries, useSearchEntries } from './useSearchEntries';

interface Row {
  key: string;
  title: string;
  detail: string;
  icon: LucideIcon;
  tone: string;
  run: () => void;
}

/** Ctrl+K: go anywhere, find anything, or start something new, without the mouse. */
export function CommandPalette({ onClose, onNavigate }: { onClose: () => void; onNavigate: (s: ScreenId) => void }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const entries = useSearchEntries();
  const { enabledSections, prefs, setPref } = useSettingsStore();
  const { resolved, setPreference } = useTheme();
  const connected = useSyncStore((s) => !!s.drive?.connected);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    return () => previous?.focus?.();
  }, []);

  const rows = useMemo<Row[]>(() => {
    const { openQuickAdd: quickAdd, openAsk } = useQuickAddStore.getState();
    const screens: Row[] = (['dashboard', ...TOGGLEABLE_SECTIONS.filter((id) => enabledSections[id] !== false), 'settings'] as ScreenId[]).map((id) => ({
      key: `screen:${id}`,
      title: sectionMeta(id).label,
      detail: 'Go to',
      icon: sectionMeta(id).icon,
      tone: sectionMeta(id).text,
      run: () => onNavigate(id),
    }));
    const action = (title: string, icon: LucideIcon, run: () => void): Row => ({ key: `do:${title}`, title, detail: 'Action', icon, tone: 'text-muted', run });
    const actions: Row[] = [
      action('New task', Plus, () => quickAdd({ kind: 'task' })),
      action('New event', Plus, () => quickAdd({ kind: 'event' })),
      action('Record money added or spent', Plus, () => quickAdd({ kind: 'money' })),
      action('Save a link', Plus, () => quickAdd({ kind: 'link' })),
      action('Ask your life', Sparkles, () => openAsk()),
      action(resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', Moon, () => setPreference(resolved === 'dark' ? 'light' : 'dark')),
      action(prefs.privacyMode ? 'Turn privacy mode off' : 'Turn privacy mode on', EyeOff, () => void setPref('privacyMode', !prefs.privacyMode)),
      ...(connected ? [action('Sync now', RefreshCw, () => void useSyncStore.getState().syncNow())] : []),
    ];
    const q = query.trim();
    if (!q) return [...actions.slice(0, 5), ...screens];
    const items: Row[] = entries.map((e) => ({
      ...e,
      run: () => {
        e.focus?.();
        onNavigate(e.section);
      },
    }));
    return [
      ...searchEntries([...screens, ...actions, ...items], q),
      { ...action(`Ask “${q}”`, Sparkles, () => openAsk(q)), detail: 'Ask your life', tone: 'text-primary' },
      { ...action(`Add “${q}”`, Plus, () => quickAdd({ text: q })), detail: 'Quick add', tone: 'text-primary' },
    ];
  }, [query, entries, enabledSections, prefs.privacyMode, setPref, resolved, setPreference, connected, onNavigate]);

  useEffect(() => setSelected(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const run = (row: Row | undefined) => {
    if (!row) return;
    onClose();
    row.run();
  };

  return (
    <div className="fixed inset-0 z-[55] flex items-start justify-center p-4 pt-[12vh]">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search and commands"
        className="animate-pop relative flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setSelected((i) => (i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            run(rows[selected]);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === 'Tab') {
            e.preventDefault();
          }
        }}
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Search size={17} className="shrink-0 text-muted" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="command-results"
            aria-activedescendant={rows[selected] ? `command-${selected}` : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search everything, or type a command"
            className="h-14 w-full bg-transparent text-base outline-none placeholder:text-muted"
          />
        </div>
        <div ref={listRef} id="command-results" role="listbox" className="overflow-y-auto p-2">
          {rows.map((row, i) => {
            const Icon = row.icon;
            return (
              <div
                key={row.key}
                id={`command-${i}`}
                role="option"
                aria-selected={i === selected}
                onMouseMove={() => i !== selected && setSelected(i)}
                onClick={() => run(row)}
                className={clsx('flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm', i === selected && 'bg-background')}
              >
                <Icon size={16} className={clsx('shrink-0', row.tone)} />
                <span className="min-w-0 flex-1 truncate">{row.title}</span>
                <span className="max-w-[45%] shrink-0 truncate text-xs text-muted">{row.detail}</span>
                {i === selected && <CornerDownLeft size={13} className="shrink-0 text-muted" />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
