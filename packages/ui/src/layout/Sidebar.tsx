import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Eye, EyeOff, PanelLeftClose, PanelLeftOpen, Pin, PinOff, Plus, Search, Sparkles } from 'lucide-react';
import clsx from 'clsx';
import { useAiStatusStore, useQuickAddStore, useSettingsStore } from '@life-manager/core';
import type { ToggleableSectionId } from '@life-manager/shared';
import type { ScreenId } from '../navigation';
import { ThemeToggle } from '../theme/ThemeToggle';
import { SyncBadge } from '../components/feedback/SyncBadge';
import { useRemembered } from '../lib/useRemembered';
import { arrangeSections, sectionMeta } from '../sections';
import logo from '../assets/logo.png';

const PROVIDER_LABEL: Record<string, string> = { gemini: 'Gemini', openai: 'OpenAI', anthropic: 'Anthropic' };

export function Sidebar({
  screen,
  onNavigate,
  onSearch,
  history,
}: {
  screen: ScreenId;
  onNavigate: (s: ScreenId) => void;
  onSearch: () => void;
  history: { back: (() => void) | null; forward: (() => void) | null };
}) {
  const { enabledSections, loaded, load, prefs, setPref } = useSettingsStore();
  const { status: aiStatus, loaded: aiStatusLoaded, load: loadAiStatus, subscribe: subscribeAiStatus } = useAiStatusStore();
  const openQuickAdd = useQuickAddStore((s) => s.openQuickAdd);
  const [size, setSize] = useRemembered('sidebar', 'wide', ['wide', 'icons'] as const);
  const [dragging, setDragging] = useState<ToggleableSectionId | null>(null);
  const small = size === 'icons';

  useEffect(() => {
    if (!loaded) load();
    if (!aiStatusLoaded) loadAiStatus();
    subscribeAiStatus();
  }, [loaded, load, aiStatusLoaded, loadAiStatus, subscribeAiStatus]);

  const { sidebar } = prefs;
  const arranged = arrangeSections(sidebar.order, sidebar.groupOf);
  const isOn = (id: ToggleableSectionId) => enabledSections[id] !== false;
  const pinned = arranged.flatMap((g) => g.ids).filter((id) => isOn(id) && sidebar.pinned.includes(id));
  const groups = arranged
    .map((g) => ({ ...g, ids: g.ids.filter((id) => isOn(id) && !sidebar.pinned.includes(id)) }))
    .filter((g) => g.ids.length > 0);

  /** Puts the dragged section where `target` is, joining its group. */
  const dropOn = (target: ToggleableSectionId, group: string) => {
    if (!dragging || dragging === target) return;
    const order = arranged.flatMap((g) => g.ids);
    const forward = order.indexOf(dragging) < order.indexOf(target);
    const next = order.filter((id) => id !== dragging);
    next.splice(next.indexOf(target) + (forward ? 1 : 0), 0, dragging);
    void setPref('sidebar', { ...sidebar, order: next, groupOf: { ...sidebar.groupOf, [dragging]: group } });
  };
  const togglePin = (id: ToggleableSectionId) =>
    void setPref('sidebar', {
      ...sidebar,
      pinned: sidebar.pinned.includes(id) ? sidebar.pinned.filter((p) => p !== id) : [...sidebar.pinned, id],
    });

  const item = (id: ScreenId, drag?: { group: string }) => {
    const { label, icon: Icon, text } = sectionMeta(id);
    const active = screen === id;
    const section = drag ? (id as ToggleableSectionId) : null;
    const isPinned = section !== null && sidebar.pinned.includes(section);
    return (
      <div
        key={id}
        className={clsx('group relative', dragging === id && 'opacity-40')}
        draggable={!!drag}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          setDragging(section);
        }}
        onDragEnd={() => setDragging(null)}
        onDragOver={(e) => dragging && drag && e.preventDefault()}
        onDrop={() => section && drag && dropOn(section, drag.group)}
      >
        <button
          onClick={() => onNavigate(id)}
          title={small ? label : undefined}
          aria-label={label}
          aria-current={active ? 'page' : undefined}
          className={clsx(
            'flex w-full items-center gap-2.5 rounded-xl py-1.5 text-sm font-medium transition-colors',
            small ? 'justify-center px-0' : 'px-3',
            active ? 'bg-background text-foreground shadow-sm' : 'text-muted hover:bg-background/60 hover:text-foreground'
          )}
        >
          <Icon size={17} className={clsx('shrink-0', active && text)} />
          {!small && <span className="truncate">{label}</span>}
        </button>
        {section && !small && (
          <button
            onClick={() => togglePin(section)}
            title={isPinned ? `Unpin ${label}` : `Pin ${label} to the top`}
            aria-label={isPinned ? `Unpin ${label}` : `Pin ${label} to the top`}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md bg-background p-1 text-muted opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
          >
            {isPinned ? <PinOff size={13} /> : <Pin size={13} />}
          </button>
        )}
      </div>
    );
  };

  const iconButton = 'rounded-lg p-1.5 text-muted transition-colors hover:bg-background hover:text-foreground disabled:pointer-events-none disabled:opacity-30';

  return (
    <aside className={clsx('flex h-full shrink-0 flex-col border-r border-border bg-surface/60 py-4', small ? 'w-16 px-2' : 'w-60 px-3')}>
      <div className={clsx('mb-3 flex items-center gap-2.5', small ? 'flex-col' : 'px-2')}>
        <img src={logo} alt="" className="h-8 w-8 shrink-0 drop-shadow-sm" />
        {!small && (
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[11px] font-medium text-muted">PakCyberbot</p>
            <p className="truncate text-sm font-semibold">Life Manager</p>
          </div>
        )}
        <button
          onClick={() => setSize(small ? 'wide' : 'icons')}
          title={small ? 'Show names' : 'Show icons only'}
          aria-label={small ? 'Show names' : 'Show icons only'}
          className={iconButton}
        >
          {small ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      <div className={clsx('mb-3 flex gap-1.5', small && 'flex-col')}>
        <button
          onClick={() => openQuickAdd()}
          title="Quick add (Ctrl+N)"
          aria-label="Quick add"
          className={clsx(
            'flex items-center justify-center gap-1.5 rounded-xl bg-primary py-2 text-sm font-medium text-onPrimary hover:opacity-90',
            !small && 'flex-1'
          )}
        >
          <Plus size={16} /> {!small && 'Add'}
        </button>
        <button
          onClick={onSearch}
          title="Search and commands (Ctrl+K)"
          aria-label="Search and commands"
          className={clsx(
            'flex items-center justify-center gap-1.5 rounded-xl border border-border py-2 text-sm text-muted hover:text-foreground',
            !small && 'flex-1'
          )}
        >
          <Search size={15} /> {!small && <kbd className="font-sans text-xs">Ctrl K</kbd>}
        </button>
        <button
          onClick={() => useQuickAddStore.getState().openAsk()}
          title="Ask your life"
          aria-label="Ask your life"
          className={clsx('flex items-center justify-center rounded-xl border border-border py-2 text-muted hover:text-foreground', !small && 'px-2.5')}
        >
          <Sparkles size={15} />
        </button>
      </div>

      {aiStatus && !aiStatus.ok && (
        <button
          onClick={() => onNavigate('settings')}
          title={aiStatus.error}
          aria-label="AI is unavailable, open Settings"
          className="mb-3 flex items-start justify-center gap-1.5 rounded-lg bg-red-500/10 px-2.5 py-2 text-left text-[11px] text-red-500 transition-colors hover:bg-red-500/15"
        >
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          {!small && (
            <span className="flex-1">
              {PROVIDER_LABEL[aiStatus.provider] ?? aiStatus.provider} {aiStatus.rateLimited ? 'usage limit reached' : 'unavailable'}. Check
              Settings.
            </span>
          )}
        </button>
      )}

      <nav className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1" aria-label="Sections">
        {item('dashboard')}
        {pinned.map((id) => item(id, { group: arranged.find((g) => g.ids.includes(id))!.group }))}
        {groups.map(({ group, ids }) => (
          <div key={group}>
            {small ? <div className="mx-3 my-1.5 border-t border-border" /> : <p className="px-3 pb-0.5 pt-2.5 text-xs text-muted/80">{group}</p>}
            {ids.map((id) => item(id, { group }))}
          </div>
        ))}
      </nav>

      <div className="shrink-0 space-y-1 border-t border-border pt-2">
        <SyncBadge compact={small} onOpenSettings={() => onNavigate('settings')} />
        {item('settings')}
        <div className={clsx('flex items-center gap-0.5 pt-1', small ? 'flex-col' : 'px-1')}>
          <button onClick={history.back ?? undefined} disabled={!history.back} title="Back (Alt+Left)" aria-label="Back" className={iconButton}>
            <ArrowLeft size={15} />
          </button>
          <button onClick={history.forward ?? undefined} disabled={!history.forward} title="Forward (Alt+Right)" aria-label="Forward" className={iconButton}>
            <ArrowRight size={15} />
          </button>
          <button
            onClick={() => void setPref('privacyMode', !prefs.privacyMode)}
            title={prefs.privacyMode ? 'Show money and health numbers' : 'Hide money and health numbers'}
            aria-label="Privacy mode"
            aria-pressed={prefs.privacyMode}
            className={clsx(iconButton, prefs.privacyMode && '!text-primary')}
          >
            {prefs.privacyMode ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
          {!small && (
            <div className="ml-auto">
              <ThemeToggle />
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
