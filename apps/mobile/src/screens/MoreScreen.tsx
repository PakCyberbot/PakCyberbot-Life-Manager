import { useMemo, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import clsx from 'clsx';
import { useSettingsStore } from '@life-manager/core';
import { arrangeSections, Card, Input, searchEntries, sectionMeta, useSearchEntries } from '@life-manager/ui';
import { isMobileSection, type MobileScreenId } from '../navigation';

export function MoreScreen({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  const { enabledSections, prefs } = useSettingsStore();
  const [query, setQuery] = useState('');
  const entries = useSearchEntries();
  const found = useMemo(() => searchEntries(entries.filter((e) => isMobileSection(e.section)), query), [entries, query]);
  const groups = arrangeSections(prefs.sidebar.order, prefs.sidebar.groupOf)
    .map((g) => ({ ...g, ids: g.ids.filter(isMobileSection).filter((id) => enabledSections[id] !== false && !prefs.mobileTabs.includes(id)) }))
    .filter((g) => g.ids.length > 0);

  const row = (id: Exclude<MobileScreenId, 'more'>) => {
    const { label, icon: Icon, text, tint } = sectionMeta(id);
    return (
      <button key={id} onClick={() => onNavigate(id)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-background">
        <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', text, tint)}>
          <Icon size={17} />
        </span>
        <span className="flex-1 text-sm font-medium">{label}</span>
        <ChevronRight size={16} className="text-muted" />
      </button>
    );
  };

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight">More</h1>
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search everything" aria-label="Search everything" className="!py-2.5 !pl-9" />
      </div>
      {query.trim() ? (
        found.length === 0 ? (
          <p className="text-sm text-muted">Nothing matches “{query.trim()}”.</p>
        ) : (
          <Card className="divide-y divide-border overflow-hidden">
            {found.map((e) => {
              const Icon = e.icon;
              return (
                <button
                  key={e.key}
                  onClick={() => {
                    e.focus?.();
                    onNavigate(e.section as MobileScreenId);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-background"
                >
                  <Icon size={17} className={clsx('shrink-0', e.tone)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{e.title}</span>
                    <span className="block truncate text-xs text-muted">{e.detail}</span>
                  </span>
                </button>
              );
            })}
          </Card>
        )
      ) : (
        <>
          {groups.map(({ group, ids }) => (
            <section key={group}>
              <h2 className="mb-1.5 px-1 text-xs text-muted">{group}</h2>
              <Card className="divide-y divide-border overflow-hidden">{ids.map(row)}</Card>
            </section>
          ))}
          <Card className="overflow-hidden">{row('settings')}</Card>
        </>
      )}
    </div>
  );
}
