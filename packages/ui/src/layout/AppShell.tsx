import { type ReactNode } from 'react';
import clsx from 'clsx';
import type { ScreenId } from '../navigation';
import { Sidebar } from './Sidebar';

export function AppShell({
  screen,
  onNavigate,
  onSearch,
  history,
  children,
}: {
  screen: ScreenId;
  onNavigate: (s: ScreenId) => void;
  onSearch: () => void;
  history: { back: (() => void) | null; forward: (() => void) | null };
  children: ReactNode;
}) {
  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <Sidebar screen={screen} onNavigate={onNavigate} onSearch={onSearch} history={history} />
      {/* Keyed so each screen starts at its own top instead of the last one's scroll position. */}
      <main key={screen} className="animate-page min-w-0 flex-1 overflow-y-auto">
        {/* Settings is mostly text, which is hard to read across a wide monitor. */}
        <div className={clsx('mx-auto px-8 py-8', screen === 'settings' ? 'max-w-4xl' : 'max-w-[1680px]')}>{children}</div>
      </main>
    </div>
  );
}
