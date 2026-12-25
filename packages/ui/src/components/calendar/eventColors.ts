/** The colours an event can have, shared by both apps' calendars and dashboards. */
export const EVENT_COLORS: { value: string; label: string; className: string; borderClassName: string; tintClassName: string }[] = [
  { value: 'blue', label: 'Blue', className: 'bg-accentCalendar', borderClassName: 'border-l-accentCalendar', tintClassName: 'bg-accentCalendar/15' },
  { value: 'violet', label: 'Violet', className: 'bg-accentGoals', borderClassName: 'border-l-accentGoals', tintClassName: 'bg-accentGoals/15' },
  { value: 'amber', label: 'Amber', className: 'bg-accentTasks', borderClassName: 'border-l-accentTasks', tintClassName: 'bg-accentTasks/15' },
  { value: 'emerald', label: 'Green', className: 'bg-emerald-500', borderClassName: 'border-l-emerald-500', tintClassName: 'bg-emerald-500/15' },
  { value: 'rose', label: 'Red', className: 'bg-accentLibrary', borderClassName: 'border-l-accentLibrary', tintClassName: 'bg-accentLibrary/15' },
];

export function eventColor(color: string) {
  return EVENT_COLORS.find((c) => c.value === color) ?? EVENT_COLORS[0];
}
