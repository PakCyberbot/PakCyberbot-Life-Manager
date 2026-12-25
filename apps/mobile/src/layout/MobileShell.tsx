import { LayoutDashboard, MoreHorizontal, Plus } from 'lucide-react';
import clsx from 'clsx';
import { useQuickAddStore, useSettingsStore } from '@life-manager/core';
import { sectionMeta } from '@life-manager/ui';
import { isMobileSection, type MobileScreenId } from '../navigation';

/** Screens with their own "+" button, where a second floating one would only be confusing. */
const OWN_ADD_BUTTON: MobileScreenId[] = ['library', 'settings', 'mindMaps'];

/** The bottom bar (a side rail when the screen is wide): Dashboard, up to three sections the user
 * picks, and More for the rest. */
export function MobileShell({
  screen,
  onNavigate,
  children,
}: {
  screen: MobileScreenId;
  onNavigate: (s: MobileScreenId) => void;
  children: React.ReactNode;
}) {
  const { prefs, enabledSections } = useSettingsStore();
  const openQuickAdd = useQuickAddStore((s) => s.openQuickAdd);
  const picked = prefs.mobileTabs.filter(isMobileSection).filter((id) => enabledSections[id] !== false);
  const tabs: { id: MobileScreenId; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'dashboard', label: 'Today', icon: LayoutDashboard },
    ...picked.map((id) => ({ id, label: sectionMeta(id).label.split(' ')[0], icon: sectionMeta(id).icon })),
    { id: 'more', label: 'More', icon: MoreHorizontal },
  ];
  // Anything without its own tab was opened from More.
  const activeTab = tabs.some((t) => t.id === screen) ? screen : 'more';

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground md:flex-row-reverse">
      <main key={screen} className="animate-page relative min-h-0 flex-1 overflow-y-auto">
        {/* env() is the status bar's real height. StatusBar.setOverlaysWebView alone isn't enough:
            newer Android always draws the app underneath it. */}
        <div className="mx-auto max-w-lg px-4 pb-24 pt-[max(1.5rem,env(safe-area-inset-top))] md:max-w-3xl md:px-8">{children}</div>
      </main>
      {!OWN_ADD_BUTTON.includes(screen) && (
        <button
          onClick={() => openQuickAdd()}
          aria-label="Quick add"
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-30 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-onPrimary shadow-lg shadow-black/20 active:opacity-80 md:bottom-6 md:right-6"
        >
          <Plus size={24} />
        </button>
      )}
      <nav
        aria-label="Sections"
        className="flex shrink-0 items-center justify-around border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:w-20 md:flex-col md:justify-center md:gap-2 md:border-r md:border-t-0 md:pb-0"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onNavigate(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={clsx(
                'flex min-w-0 flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition-colors md:w-full md:flex-none',
                active ? 'text-primary' : 'text-muted'
              )}
            >
              <Icon size={21} />
              {tab.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
