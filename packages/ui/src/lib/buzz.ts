/** Per device, like the theme. */
export const VIBRATION_OFF_KEY = 'vibrationOff';

/** A light tap under the finger. Does nothing on a computer, or when switched off. */
export function buzz(ms = 12): void {
  if (!localStorage.getItem(VIBRATION_OFF_KEY)) navigator.vibrate?.(ms);
}
