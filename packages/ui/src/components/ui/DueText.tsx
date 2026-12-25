import clsx from 'clsx';
import { dueInfo, formatDate } from '@life-manager/shared';

/** A due date that shows its urgency: red when late, amber when close. `done` keeps it calm. */
export function DueText({ date, done = false, className }: { date: string; done?: boolean; className?: string }) {
  if (done) return <span className={className}>{formatDate(date)}</span>;
  const { label, tone } = dueInfo(date, new Date());
  return (
    <span title={formatDate(date)} className={clsx(className, tone === 'late' && 'font-medium text-red-500', tone === 'soon' && 'font-medium text-amber-500')}>
      {label}
    </span>
  );
}
