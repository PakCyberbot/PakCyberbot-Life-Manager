import { useEffect, useState } from 'react';
import { CalendarDays, CheckSquare, Inbox, Link2, NotebookPen, Target, Trash2 } from 'lucide-react';
import { useGoalsStore, useInboxStore, useNotesStore, useQuickAddStore, useUiFocusStore } from '@life-manager/core';
import { parseQuick, type InboxItem, type ToggleableSectionId } from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { Input } from '../components/ui/FormControls';
import { Page } from './bits';

/** Catch it now, decide later. Each item leaves only once it has become something else. */
export function InboxPage({ onBack, onNavigate }: { onBack?: () => void; onNavigate: (s: ToggleableSectionId) => void }) {
  const { items, loaded, fetch, add, remove } = useInboxStore();
  const openQuickAdd = useQuickAddStore((s) => s.openQuickAdd);
  const [text, setText] = useState('');
  useEffect(() => {
    if (!loaded) void fetch();
  }, [loaded, fetch]);

  const done = (item: InboxItem) => remove(item.id);
  const sortAs = (item: InboxItem, kind: 'task' | 'event' | 'link') => openQuickAdd({ text: item.text, kind, onSaved: () => void done(item) });
  const toGoal = async (item: InboxItem) => {
    const goal = await useGoalsStore.getState().addGoal({ title: item.text, type: 'short-term' });
    await done(item);
    useUiFocusStore.getState().setGoalFocus(goal.id);
    onNavigate('goals');
  };
  const toNote = async (item: InboxItem) => {
    const [title, ...rest] = item.text.split('\n');
    const note = await useNotesStore.getState().add({ title: title.slice(0, 80), body: title.length > 80 ? item.text : rest.join('\n'), links: '[]', pinned: 0 });
    await done(item);
    useUiFocusStore.getState().setNoteFocus(note.id);
    onNavigate('notes');
  };

  return (
    <Page title="Inbox" subtitle="Drop any thought here, sort it when you have a minute." onBack={onBack}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          void add({ text: text.trim() });
          setText('');
        }}
      >
        <Input autoFocus={!onBack} value={text} onChange={(e) => setText(e.target.value)} placeholder="What's on your mind?" aria-label="New thought" />
        <Button type="submit" disabled={!text.trim()}>
          Add
        </Button>
      </form>
      {loaded && items.length === 0 ? (
        <EmptyState icon={<Inbox size={28} />} title="Inbox is empty" description="Everything you caught has a home." />
      ) : (
        <div className="space-y-2.5">
          {[...items]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map((item) => (
              <Card key={item.id} className="p-4">
                <p className="whitespace-pre-wrap break-words text-sm">{item.text}</p>
                <div className="-mx-1.5 mt-2 flex flex-wrap items-center">
                  <Button size="sm" variant="ghost" className="!px-2" onClick={() => sortAs(item, 'task')}>
                    <CheckSquare size={14} /> Task
                  </Button>
                  <Button size="sm" variant="ghost" className="!px-2" onClick={() => sortAs(item, 'event')}>
                    <CalendarDays size={14} /> Event
                  </Button>
                  <Button size="sm" variant="ghost" className="!px-2" onClick={() => void toGoal(item)}>
                    <Target size={14} /> Goal
                  </Button>
                  <Button size="sm" variant="ghost" className="!px-2" onClick={() => void toNote(item)}>
                    <NotebookPen size={14} /> Note
                  </Button>
                  {parseQuick(item.text, new Date()).kind === 'link' && (
                    <Button size="sm" variant="ghost" className="!px-2" onClick={() => sortAs(item, 'link')}>
                      <Link2 size={14} /> Link
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" className="ml-auto !px-2" aria-label="Delete" onClick={() => void remove(item.id)}>
                    <Trash2 size={14} />
                  </Button>
                </div>
              </Card>
            ))}
        </div>
      )}
    </Page>
  );
}
