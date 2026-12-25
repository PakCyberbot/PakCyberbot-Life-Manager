import { useEffect, useState } from 'react';
import { useEntertainmentStore } from '@life-manager/core';
import { ADDICTIVENESS_TONE, Card, Badge, Dialog, EmptyState, ENTERTAINMENT_STATUS_LABEL, EntertainmentFacts, Field, Select, Textarea, VERDICT_TONE } from '@life-manager/ui';
import type { Entertainment, EntertainmentStatus } from '@life-manager/shared';
import { Clapperboard } from 'lucide-react';
import { SectionHeader } from '../../components/SectionHeader';
import type { MobileScreenId } from '../../navigation';

export function EntertainmentView({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  const { items, fetchItems, loaded } = useEntertainmentStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = items.find((i) => i.id === openId);

  useEffect(() => {
    if (!loaded) fetchItems();
  }, [loaded, fetchItems]);

  return (
    <div>
      <SectionHeader title="Entertainment" subtitle="Tap one for the full verdict. Add new ones on desktop." onBack={() => onNavigate('more')} />
      {items.length === 0 ? (
        <EmptyState icon={<Clapperboard size={24} />} title="Nothing added yet" />
      ) : (
        <div className="grid gap-2.5 md:grid-cols-2">
          {items.map((i) => (
            <Card key={i.id} className="overflow-hidden">
              <button onClick={() => setOpenId(i.id)} className="flex h-full w-full gap-3 p-3.5 text-left active:bg-background">
                {i.thumbnail ? (
                  <img src={i.thumbnail} alt="" className="h-16 w-12 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="flex h-16 w-12 shrink-0 items-center justify-center rounded-lg bg-accentLibrary/10">
                    <Clapperboard size={16} className="text-accentLibrary" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{i.title}</span>
                  <span className="block text-xs capitalize text-muted">{i.type}</span>
                  <span className="mt-1.5 flex items-center gap-1.5">
                    {i.verdict && <Badge tone={VERDICT_TONE[i.verdict]}>{i.verdict}</Badge>}
                    <span className="text-xs text-muted">{ENTERTAINMENT_STATUS_LABEL[i.status]}</span>
                  </span>
                  {i.reasoning && <span className="mt-1 line-clamp-2 text-xs text-muted">{i.reasoning}</span>}
                </span>
              </button>
            </Card>
          ))}
        </div>
      )}
      {open && <Details item={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function Details({ item, onClose }: { item: Entertainment; onClose: () => void }) {
  const { updateStatus, updateNotes } = useEntertainmentStore();
  const [notes, setNotes] = useState(item.notes ?? '');
  return (
    <Dialog open onClose={onClose} title={item.title} savesAsYouGo>
      <div className="space-y-4">
        {item.thumbnail && <img src={item.thumbnail} alt="" className="max-h-52 w-full rounded-xl object-contain" />}
        {item.verdict ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={VERDICT_TONE[item.verdict]}>{item.verdict}</Badge>
              {item.addictiveness && <Badge tone={ADDICTIVENESS_TONE[item.addictiveness]}>{item.addictiveness} addictiveness</Badge>}
            </div>
            <p className="text-sm leading-relaxed">{item.reasoning}</p>
            <EntertainmentFacts item={item} />
          </div>
        ) : (
          <p className="text-sm text-muted">No verdict yet. It is written on desktop.</p>
        )}
        <Field label="Status">
          <Select value={item.status} onChange={(e) => void updateStatus(item.id, e.target.value as EntertainmentStatus)}>
            {(Object.keys(ENTERTAINMENT_STATUS_LABEL) as EntertainmentStatus[]).map((s) => (
              <option key={s} value={s}>
                {ENTERTAINMENT_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Your own take">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => void updateNotes(item.id, notes)} rows={3} />
        </Field>
      </div>
    </Dialog>
  );
}
