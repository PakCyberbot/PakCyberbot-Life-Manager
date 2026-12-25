import { useCallback, useEffect, useState } from 'react';
import { TOGGLEABLE_SECTIONS } from '@life-manager/shared';
import type { ScreenId } from '../navigation';

const KEY = 'life-manager:remember:screen';
const KNOWN: ScreenId[] = ['dashboard', ...TOGGLEABLE_SECTIONS, 'settings'];
const MAX = 50;

/** The open screen, with back and forward like a browser: Alt+arrows, the mouse's side buttons, and
 * it reopens where it was left. */
export function useHistory() {
  const [state, setState] = useState<{ list: ScreenId[]; at: number }>(() => {
    const last = localStorage.getItem(KEY) as ScreenId | null;
    return { list: [last && KNOWN.includes(last) ? last : 'dashboard'], at: 0 };
  });
  const screen = state.list[state.at];

  useEffect(() => localStorage.setItem(KEY, screen), [screen]);

  const navigate = useCallback((to: ScreenId) => {
    setState((s) => {
      if (s.list[s.at] === to) return s;
      const list = [...s.list.slice(0, s.at + 1), to].slice(-MAX);
      return { list, at: list.length - 1 };
    });
  }, []);
  const step = useCallback((by: 1 | -1) => setState((s) => (s.list[s.at + by] ? { ...s, at: s.at + by } : s)), []);

  useEffect(() => {
    const dialogOpen = () => !!document.querySelector('[role="dialog"]');
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || dialogOpen()) return;
      e.preventDefault();
      step(e.key === 'ArrowLeft' ? -1 : 1);
    };
    const onMouse = (e: MouseEvent) => {
      if ((e.button !== 3 && e.button !== 4) || dialogOpen()) return;
      e.preventDefault();
      step(e.button === 3 ? -1 : 1);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mouseup', onMouse);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mouseup', onMouse);
    };
  }, [step]);

  return {
    screen,
    navigate,
    back: state.at > 0 ? () => step(-1) : null,
    forward: state.at < state.list.length - 1 ? () => step(1) : null,
  };
}
