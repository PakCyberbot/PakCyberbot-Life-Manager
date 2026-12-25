import { useEffect, useState } from 'react';
import { Compass, Plus } from 'lucide-react';
import clsx from 'clsx';
import { addUsualAreas, useAreasStore, useDailyLogsStore, useGoalsStore, useHabitsStore, useTasksStore, useTimeTableStore } from '@life-manager/core';
import { areaReports, formatMinutes, toLocalDateKey, type LifeArea, type ToggleableSectionId } from '@life-manager/shared';
import { eventColor } from '../components/calendar/eventColors';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Field, Input } from '../components/ui/FormControls';
import { ColorField, RowActions } from './bits';

export function AreasTab({ onNavigate }: { onNavigate: (s: ToggleableSectionId) => void }) {
  const { items: areas, loaded, fetch, remove } = useAreasStore();
  const goals = useGoalsStore((s) => s.goals);
  const tasks = useTasksStore((s) => s.tasks);
  const habits = useHabitsStore((s) => s.items);
  const doneByRef = useDailyLogsStore((s) => s.doneByRef);
  const timeTable = useTimeTableStore();
  const [form, setForm] = useState<{ area: LifeArea | null } | null>(null);
  useEffect(() => {
    if (!loaded) void fetch();
    if (!timeTable.loaded) void timeTable.fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const slots = timeTable.slots.filter((s) => s.tableId === timeTable.activeTableId);
  const reports = areaReports({ areas, goals, tasks, habits, slots, doneByRef }, toLocalDateKey(new Date()));

  if (loaded && areas.length === 0) {
    return (
      <EmptyState
        icon={<Compass size={28} />}
        title="Which parts of life matter to you?"
        description="Give goals, habits and time slots an area, and see which one you're neglecting."
        action={
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void addUsualAreas()}>
              Use Health, Career, Money, Family, Learning
            </Button>
            <Button size="sm" variant="outline" onClick={() => setForm({ area: null })}>
              Add my own
            </Button>
            {form && <AreaDialog area={form.area} onClose={() => setForm(null)} />}
          </div>
        }
      />
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {reports.map((r) => (
          <Card key={r.area.id} className="p-4">
            <div className="flex items-center gap-2.5">
              <span className={clsx('h-3 w-3 shrink-0 rounded-full', eventColor(r.area.color).className)} />
              <p className="min-w-0 flex-1 truncate text-sm font-semibold">{r.area.name}</p>
              {r.neglected && <Badge tone="warning">Needs attention</Badge>}
              <RowActions name={r.area.name} onEdit={() => setForm({ area: r.area })} onRemove={() => void remove(r.area.id)} />
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-xs text-muted">
              <div>
                <dt className="sr-only">Done</dt>
                <dd>
                  <span className="block text-base font-semibold text-foreground">{r.actions}</span> done in 4 weeks
                </dd>
              </div>
              <div>
                <dt className="sr-only">Planned time</dt>
                <dd>
                  <span className="block text-base font-semibold text-foreground">{r.minutesPerWeek ? formatMinutes(r.minutesPerWeek) : '0h'}</span> planned a week
                </dd>
              </div>
              <div>
                <dt className="sr-only">Last activity</dt>
                <dd>
                  <span className="block text-base font-semibold text-foreground">{r.daysSinceLast === null ? 'Never' : r.daysSinceLast === 0 ? 'Today' : `${r.daysSinceLast}d ago`}</span> last activity
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-muted">
              {[...r.goals.map((g) => g.title), ...r.habits.map((h) => h.title)].join(', ') || (
                <>
                  Nothing here yet. Set an area on a{' '}
                  <button className="text-foreground underline underline-offset-2" onClick={() => onNavigate('goals')}>
                    goal
                  </button>{' '}
                  or{' '}
                  <button className="text-foreground underline underline-offset-2" onClick={() => onNavigate('habits')}>
                    habit
                  </button>
                  .
                </>
              )}
            </p>
          </Card>
        ))}
      </div>
      <Button size="sm" variant="outline" onClick={() => setForm({ area: null })}>
        <Plus size={14} /> Add area
      </Button>
      {form && <AreaDialog area={form.area} onClose={() => setForm(null)} />}
    </div>
  );
}

function AreaDialog({ area, onClose }: { area: LifeArea | null; onClose: () => void }) {
  const { add, update } = useAreasStore();
  const [name, setName] = useState(area?.name ?? '');
  const [color, setColor] = useState(area?.color ?? 'blue');
  return (
    <Dialog open onClose={onClose} title={area ? 'Edit area' : 'New area'}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          if (area) await update(area.id, { name: name.trim(), color });
          else await add({ name: name.trim(), color });
          onClose();
        }}
      >
        <Field label="Name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <ColorField value={color} onChange={setColor} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!name.trim()}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
