import { useState } from 'react';

/** useState that this device remembers between visits, for things like the open tab. `allowed`
 * guards against a stored value that no longer exists. */
export function useRemembered<T extends string>(key: string, initial: T, allowed?: readonly T[]): [T, (value: T) => void] {
  const storageKey = `life-manager:remember:${key}`;
  const [value, setValue] = useState<T>(() => {
    const stored = localStorage.getItem(storageKey) as T | null;
    return stored !== null && (!allowed || allowed.includes(stored)) ? stored : initial;
  });
  return [
    value,
    (next) => {
      setValue(next);
      localStorage.setItem(storageKey, next);
    },
  ];
}
