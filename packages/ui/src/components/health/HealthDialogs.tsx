// Forms for everything in Health, used by both apps. Mount one only while it's open, so it starts fresh.

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { useHealthStore } from '@life-manager/core';
import {
  DAY_NAMES,
  toLocalDateKey,
  type BodyMetric,
  type DoctorAppointment,
  type Exercise,
  type ExerciseCategory,
} from '@life-manager/shared';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Field, Input, Select, Textarea } from '../ui/FormControls';

/** What <input type="datetime-local"> takes, in local time. */
function dateTimeInputValue(d: Date): string {
  return `${toLocalDateKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** The unit last used, so nobody logging in pounds has to pick it every time. */
export function latestUnit(metrics: BodyMetric[]): string {
  return [...metrics].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))[0]?.unit ?? 'kg';
}

export function ExerciseDialog({ exercise, onClose }: { exercise?: Exercise | null; onClose: () => void }) {
  const { addExercise, updateExercise, removeExercise } = useHealthStore();
  const [name, setName] = useState(exercise?.name ?? '');
  const [category, setCategory] = useState<ExerciseCategory>(exercise?.category ?? 'strength');
  const [days, setDays] = useState<Set<number>>(() => new Set(exercise ? exercise.daysOfWeek.split(',').map(Number) : []));
  const [durationMinutes, setDurationMinutes] = useState(exercise?.durationMinutes ? String(exercise.durationMinutes) : '');
  const [sets, setSets] = useState(exercise?.sets ? String(exercise.sets) : '');
  const [reps, setReps] = useState(exercise?.reps ? String(exercise.reps) : '');
  const [notes, setNotes] = useState(exercise?.notes ?? '');
  const [videoUrl, setVideoUrl] = useState(exercise?.videoUrl ?? '');

  const toggleDay = (d: number) => {
    const next = new Set(days);
    next.has(d) ? next.delete(d) : next.add(d);
    setDays(next);
  };

  const submit = async () => {
    if (!name.trim() || days.size === 0) return;
    const fields = {
      name: name.trim(),
      category,
      daysOfWeek: [...days].sort().join(','),
      durationMinutes: durationMinutes ? Number(durationMinutes) : null,
      sets: sets ? Number(sets) : null,
      reps: reps ? Number(reps) : null,
      notes: notes.trim() || null,
      videoUrl: videoUrl.trim() || null,
    };
    if (exercise) await updateExercise(exercise.id, fields);
    else await addExercise(fields);
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={exercise ? 'Edit exercise' : 'New exercise'}>
      <div className="space-y-3">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Push-ups" autoFocus />
        </Field>
        <Field label="Category">
          <Select value={category} onChange={(e) => setCategory(e.target.value as ExerciseCategory)}>
            <option value="strength">Strength</option>
            <option value="cardio">Cardio</option>
            <option value="flexibility">Flexibility</option>
            <option value="other">Other</option>
          </Select>
        </Field>
        <Field label="Repeats on">
          <div className="flex flex-wrap gap-1.5">
            {DAY_NAMES.map((d, i) => (
              <button
                key={d}
                type="button"
                onClick={() => toggleDay(i)}
                className={clsx(
                  'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                  days.has(i) ? 'bg-accentHealth text-white' : 'bg-background text-muted hover:text-foreground'
                )}
              >
                {d.slice(0, 3)}
              </button>
            ))}
          </div>
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Duration (min)">
            <Input type="number" min={0} value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} />
          </Field>
          <Field label="Sets">
            <Input type="number" min={0} value={sets} onChange={(e) => setSets(e.target.value)} />
          </Field>
          <Field label="Reps">
            <Input type="number" min={0} value={reps} onChange={(e) => setReps(e.target.value)} />
          </Field>
        </div>
        <Field label="Notes (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <Field label="Reference video (optional)">
          <Input
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="Paste a YouTube link to look up proper form"
          />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          {exercise && (
            <Button
              variant="danger"
              className="mr-auto"
              onClick={async () => {
                await removeExercise(exercise.id);
                onClose();
              }}
            >
              <Trash2 size={14} /> Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!name.trim() || days.size === 0}>
            {exercise ? 'Save' : 'Add'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function AppointmentDialog({ appointment, onClose }: { appointment?: DoctorAppointment | null; onClose: () => void }) {
  const { addAppointment, updateAppointment, removeAppointment } = useHealthStore();
  const [doctorName, setDoctorName] = useState(appointment?.doctorName ?? '');
  const [specialty, setSpecialty] = useState(appointment?.specialty ?? '');
  const [appointmentAt, setAppointmentAt] = useState(appointment ? dateTimeInputValue(new Date(appointment.appointmentAt)) : '');
  const [reason, setReason] = useState(appointment?.reason ?? '');
  const [notes, setNotes] = useState(appointment?.notes ?? '');

  const submit = async () => {
    if (!doctorName.trim() || !appointmentAt) return;
    const fields = {
      doctorName: doctorName.trim(),
      specialty: specialty.trim() || null,
      appointmentAt: new Date(appointmentAt).toISOString(),
      reason: reason.trim() || null,
      notes: notes.trim() || null,
    };
    if (appointment) await updateAppointment(appointment.id, fields);
    else await addAppointment(fields);
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={appointment ? 'Edit appointment' : 'New doctor appointment'}>
      <div className="space-y-3">
        <Field label="Doctor name">
          <Input value={doctorName} onChange={(e) => setDoctorName(e.target.value)} placeholder="e.g. Dr. Ahmed" autoFocus />
        </Field>
        <Field label="Specialty (optional)">
          <Input value={specialty} onChange={(e) => setSpecialty(e.target.value)} placeholder="e.g. Dentist" />
        </Field>
        <Field label="Date & time">
          <Input type="datetime-local" value={appointmentAt} onChange={(e) => setAppointmentAt(e.target.value)} />
        </Field>
        <Field label="Reason (optional)">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Annual checkup" />
        </Field>
        <Field label="Notes (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          {appointment && (
            <Button
              variant="danger"
              className="mr-auto"
              onClick={async () => {
                await removeAppointment(appointment.id);
                onClose();
              }}
            >
              <Trash2 size={14} /> Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!doctorName.trim() || !appointmentAt}>
            {appointment ? 'Save' : 'Add'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function FoodDialog({ onClose }: { onClose: () => void }) {
  const { addFood } = useHealthStore();
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!name.trim() || !quantity.trim()) return;
    setSubmitting(true);
    await addFood(name.trim(), quantity.trim(), price ? Number(price) : null);
    setSubmitting(false);
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title="Log food">
      <div className="space-y-3">
        <Field label="Food name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Grilled chicken breast" autoFocus />
        </Field>
        <Field label="Quantity">
          <Input value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="e.g. 200g" />
        </Field>
        <Field label="Price (optional)">
          <Input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <p className="text-xs text-muted">
          Benefits, a calorie estimate, and any considerations generate automatically after you add it.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!name.trim() || !quantity.trim() || submitting}>
            {submitting ? 'Adding…' : 'Add'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function MetricDialog({ metric, onClose }: { metric?: BodyMetric | null; onClose: () => void }) {
  const { metrics, addMetric, updateMetric, removeMetric } = useHealthStore();
  const [date, setDate] = useState(metric ? metric.date.slice(0, 10) : toLocalDateKey(new Date()));
  const [weight, setWeight] = useState(metric ? String(metric.weight) : '');
  const [unit, setUnit] = useState(() => metric?.unit ?? latestUnit(metrics));
  const [notes, setNotes] = useState(metric?.notes ?? '');

  const submit = async () => {
    if (!weight) return;
    if (metric) await updateMetric(metric.id, { date, weight: Number(weight), unit, notes: notes.trim() || null });
    else await addMetric(date, Number(weight), unit, notes.trim() || null);
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={metric ? 'Edit weight' : 'Log weight'}>
      <div className="space-y-3">
        <Field label="Date">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Weight">
            <Input type="number" min={0} step="0.1" value={weight} onChange={(e) => setWeight(e.target.value)} autoFocus />
          </Field>
          <Field label="Unit">
            <Select value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="kg">kg</option>
              <option value="lb">lb</option>
            </Select>
          </Field>
        </div>
        <Field label="Notes (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          {metric && (
            <Button
              variant="danger"
              className="mr-auto"
              onClick={async () => {
                await removeMetric(metric.id);
                onClose();
              }}
            >
              <Trash2 size={14} /> Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!weight}>
            {metric ? 'Save' : 'Add'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
