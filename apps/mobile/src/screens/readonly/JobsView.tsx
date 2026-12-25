import { useEffect } from 'react';
import { getApi, useJobsStore } from '@life-manager/core';
import { Card, EmptyState } from '@life-manager/ui';
import { formatDate } from '@life-manager/shared';
import { Briefcase, ExternalLink } from 'lucide-react';
import { SectionHeader } from '../../components/SectionHeader';
import type { MobileScreenId } from '../../navigation';

export function JobsView({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  const { searches, listingsBySearch, fetchSearches, fetchCachedListings, loaded } = useJobsStore();

  useEffect(() => {
    if (!loaded) fetchSearches();
  }, [loaded, fetchSearches]);

  useEffect(() => {
    for (const s of searches) fetchCachedListings(s.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searches.length]);

  const withListings = searches.filter((s) => listingsBySearch[s.id]?.length);

  return (
    <div>
      <SectionHeader title="Jobs" subtitle="Tap a job to open it. Searches run on desktop." onBack={() => onNavigate('more')} />
      {withListings.length === 0 ? (
        <EmptyState icon={<Briefcase size={24} />} title="No listings yet" description="Refresh a search on desktop and sync." />
      ) : (
        withListings.map((s) => (
          <section key={s.id} className="mb-6">
            {withListings.length > 1 && <h2 className="mb-2 text-sm font-semibold text-muted">{s.label}</h2>}
            <div className="grid gap-2.5 md:grid-cols-2">
              {listingsBySearch[s.id].map((j) => (
                <Card key={j.id} className="overflow-hidden">
                  <button onClick={() => void getApi().system.openExternal(j.url)} className="flex h-full w-full items-start gap-3 p-3.5 text-left active:bg-background">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{j.title}</span>
                      <span className="block text-xs text-muted">{[j.company ?? 'Unknown company', j.location].filter(Boolean).join(' · ')}</span>
                      {j.aiNote && <span className="mt-1.5 block text-xs">{j.aiNote}</span>}
                      <span className="mt-1.5 block text-[11px] text-muted">{[j.source, j.postedAt && formatDate(j.postedAt)].filter(Boolean).join(' · ')}</span>
                    </span>
                    <ExternalLink size={15} className="mt-0.5 shrink-0 text-muted" aria-label="Opens in the browser" />
                  </button>
                </Card>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
