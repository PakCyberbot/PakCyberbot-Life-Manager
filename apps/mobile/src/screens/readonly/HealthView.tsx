import { useEffect, useState } from 'react';
import { useHealthStore } from '@life-manager/core';
import { DAY_NAMES, formatDate, type BodyMetric, type DoctorAppointment, type Exercise } from '@life-manager/shared';
import { AppointmentDialog, Button, Card, EmptyState, ExerciseDialog, ExerciseRow, FoodDialog, MetricDialog, RowActions, Tabs, useRemembered, useWeightChart } from '@life-manager/ui';
import { HeartPulse, Plus } from 'lucide-react';
import { SectionHeader } from '../../components/SectionHeader';
import type { MobileScreenId } from '../../navigation';

type Tab = 'exercise' | 'weight' | 'food' | 'doctor';
/** null = a new one. */
type Form = { tab: 'exercise'; row: Exercise | null } | { tab: 'weight'; row: BodyMetric | null } | { tab: 'food'; row: null } | { tab: 'doctor'; row: DoctorAppointment | null };

export function HealthView({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  const { exercises, appointments, foods, metrics, fetchAll, loaded, removeExercise, removeAppointment, removeFood, removeMetric } = useHealthStore();
  const [tab, setTab] = useRemembered<Tab>('health', 'exercise', ['exercise', 'weight', 'food', 'doctor']);
  const [form, setForm] = useState<Form | null>(null);
  const weightChart = useWeightChart();

  useEffect(() => {
    if (!loaded) fetchAll();
  }, [loaded, fetchAll]);

  const today = new Date().getDay();
  const isToday = (e: Exercise) => e.daysOfWeek.split(',').map(Number).includes(today);
  const others = exercises.filter((e) => !isToday(e));
  const now = Date.now();
  const byDate = [...appointments].sort((a, b) => a.appointmentAt.localeCompare(b.appointmentAt));
  const upcoming = byDate.filter((a) => new Date(a.appointmentAt).getTime() >= now);
  const past = byDate.filter((a) => new Date(a.appointmentAt).getTime() < now).reverse();
  const count = { exercise: exercises.length, weight: metrics.length, food: foods.length, doctor: appointments.length }[tab];

  const exerciseRow = (e: Exercise, detail?: string) => (
    <ExerciseRow key={e.id} exercise={e} canTick={isToday(e)} detail={detail} actions={<RowActions name={e.name} onEdit={() => setForm({ tab: 'exercise', row: e })} onRemove={() => void removeExercise(e.id)} />} />
  );
  const appointment = (a: DoctorAppointment) => (
    <Card key={a.id} className="flex items-center gap-2 py-2.5 pl-4 pr-1">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{a.doctorName}</p>
        <p className="truncate text-xs text-muted">
          {[a.specialty, formatDate(a.appointmentAt), new Date(a.appointmentAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }), a.reason].filter(Boolean).join(' · ')}
        </p>
      </div>
      <RowActions name={a.doctorName} onEdit={() => setForm({ tab: 'doctor', row: a })} onRemove={() => void removeAppointment(a.id)} />
    </Card>
  );

  return (
    <div>
      <SectionHeader
        title="Health"
        onBack={() => onNavigate('more')}
        right={
          <Button size="sm" onClick={() => setForm({ tab, row: null } as Form)}>
            <Plus size={14} /> {{ exercise: 'Exercise', weight: 'Weight', food: 'Food', doctor: 'Visit' }[tab]}
          </Button>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'exercise', label: 'Exercise' },
          { id: 'weight', label: 'Weight' },
          { id: 'food', label: 'Food' },
          { id: 'doctor', label: 'Doctor' },
        ]}
      />
      <div className="mt-4 space-y-2">
        {count === 0 && <EmptyState icon={<HeartPulse size={24} />} title="Nothing here yet" />}
        {tab === 'exercise' && exercises.length > 0 && (
          <>
            <h2 className="text-sm font-semibold text-muted">{DAY_NAMES[today]}</h2>
            {others.length === exercises.length && <p className="text-xs text-muted">Rest day.</p>}
            {exercises.filter(isToday).map((e) => exerciseRow(e))}
            {others.length > 0 && <h2 className="pt-3 text-sm font-semibold text-muted">Other days</h2>}
            {others.map((e) => exerciseRow(e, e.daysOfWeek.split(',').map((d) => DAY_NAMES[Number(d)]?.slice(0, 3)).join(', ')))}
          </>
        )}
        {tab === 'weight' && weightChart && <Card className="p-4">{weightChart}</Card>}
        {tab === 'weight' &&
          [...metrics]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((m) => (
              <Card key={m.id} className="flex items-center gap-2 py-2 pl-4 pr-1">
                <p className="flex-1 text-sm font-medium">
                  <span className="private">
                    {m.weight} {m.unit}
                  </span>
                </p>
                <p className="text-xs text-muted">{formatDate(m.date)}</p>
                <RowActions name="weight" onEdit={() => setForm({ tab: 'weight', row: m })} onRemove={() => void removeMetric(m.id)} />
              </Card>
            ))}
        {tab === 'food' &&
          foods.map((f) => (
            <Card key={f.id} className="py-2.5 pl-4 pr-1">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{f.name}</p>
                  <p className="truncate text-xs text-muted">{[f.quantity, f.caloriesEstimate].filter(Boolean).join(' · ')}</p>
                </div>
                <RowActions name={f.name} onRemove={() => void removeFood(f.id)} />
              </div>
              {(f.benefits || f.considerations) && (
                <details className="mt-1 pr-3 text-xs">
                  <summary className="py-1 text-muted">Nutrition</summary>
                  {f.benefits && <p className="mt-1">{f.benefits}</p>}
                  {f.considerations && <p className="mt-1 text-muted">{f.considerations}</p>}
                </details>
              )}
            </Card>
          ))}
        {tab === 'doctor' && upcoming.map(appointment)}
        {tab === 'doctor' && past.length > 0 && <h2 className="pt-3 text-sm font-semibold text-muted">Past</h2>}
        {tab === 'doctor' && past.map(appointment)}
      </div>
      {form?.tab === 'exercise' && <ExerciseDialog exercise={form.row ?? undefined} onClose={() => setForm(null)} />}
      {form?.tab === 'weight' && <MetricDialog metric={form.row ?? undefined} onClose={() => setForm(null)} />}
      {form?.tab === 'food' && <FoodDialog onClose={() => setForm(null)} />}
      {form?.tab === 'doctor' && <AppointmentDialog appointment={form.row ?? undefined} onClose={() => setForm(null)} />}
    </div>
  );
}
