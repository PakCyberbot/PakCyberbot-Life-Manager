import { useEffect, useState } from 'react';
import { useEarningWaysStore } from '@life-manager/core';
import { Badge, Card, Dialog, EARNING_STATUS_LABEL, EarningGuide, EmptyState, Field, Select, Textarea } from '@life-manager/ui';
import type { EarningWay, EarningWayStatus } from '@life-manager/shared';
import { Banknote } from 'lucide-react';
import { SectionHeader } from '../../components/SectionHeader';
import type { MobileScreenId } from '../../navigation';

export function EarningWaysView({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  const { items, fetchItems, loaded } = useEarningWaysStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = items.find((i) => i.id === openId);

  useEffect(() => {
    if (!loaded) fetchItems();
  }, [loaded, fetchItems]);

  return (
    <div>
      <SectionHeader title="Earning Ways" subtitle="Tap one for its guide. Add new ones on desktop." onBack={() => onNavigate('more')} />
      {items.length === 0 ? (
        <EmptyState icon={<Banknote size={24} />} title="No ideas yet" />
      ) : (
        <div className="grid gap-2.5 md:grid-cols-2">
          {items.map((i) => (
            <Card key={i.id} className="overflow-hidden">
              <button onClick={() => setOpenId(i.id)} className="block h-full w-full p-4 text-left active:bg-background">
                <span className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold">{i.title}</span>
                  <Badge tone="money">{EARNING_STATUS_LABEL[i.status]}</Badge>
                </span>
                <span className="mt-0.5 block text-xs capitalize text-muted">
                  {i.category} · {i.source === 'ai' ? 'AI suggested' : 'Your idea'}
                </span>
                {(i.notes || i.guideOverview) && <span className="mt-1.5 line-clamp-3 text-xs text-muted">{i.notes || i.guideOverview}</span>}
              </button>
            </Card>
          ))}
        </div>
      )}
      {open && <Details item={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function Details({ item, onClose }: { item: EarningWay; onClose: () => void }) {
  const { updateStatus, updateNotes } = useEarningWaysStore();
  const [notes, setNotes] = useState(item.notes ?? '');
  return (
    <Dialog open onClose={onClose} title={item.title} savesAsYouGo>
      <div className="space-y-4">
        {item.guideOverview ? <EarningGuide item={item} /> : <p className="text-sm text-muted">No guide yet. Open this idea on desktop to have one written.</p>}
        <Field label="Status">
          <Select value={item.status} onChange={(e) => void updateStatus(item.id, e.target.value as EarningWayStatus)}>
            {(Object.keys(EARNING_STATUS_LABEL) as EarningWayStatus[]).map((s) => (
              <option key={s} value={s}>
                {EARNING_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Your notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => void updateNotes(item.id, notes)} rows={3} />
        </Field>
      </div>
    </Dialog>
  );
}
