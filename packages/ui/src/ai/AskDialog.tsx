import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { getApi, useQuickAddStore, useSettingsStore, useUiFocusStore } from '@life-manager/core';
import { ASK_TOPICS, askPrompt, gatherAsk, readAskAnswer, topicsFor, type AskAnswer, type AskRecord, type AskTopicId, type BaseRow, type ToggleableSectionId } from '@life-manager/shared';
import { Dialog } from '../components/ui/Dialog';
import { Input } from '../components/ui/FormControls';
import { sectionMeta } from '../sections';
import { AiRequest } from './AiRequest';

const EXAMPLES = ["What's overdue?", 'What did I spend on food this month?', 'Which goals have not moved lately?', 'What does next week look like?'];
const SHOWN = 8;

/** Ask about your own records. Only the chosen kinds are read, and nothing is sent until you say so. */
export function AskDialog({ initial = '', onClose, onNavigate }: { initial?: string; onClose: () => void; onNavigate: (s: ToggleableSectionId) => void }) {
  const [question, setQuestion] = useState(initial);
  /** Set once the user changes the choice; until then it follows the question. */
  const [picked, setPicked] = useState<AskTopicId[] | null>(null);
  const [tables, setTables] = useState<Record<string, BaseRow[]>>({});
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [showAll, setShowAll] = useState(false);
  const currency = useSettingsStore((s) => s.currency);

  const asked = question.trim();
  const topics = picked ?? (asked ? topicsFor(asked) : []);
  const needed = [...new Set(ASK_TOPICS.filter((t) => topics.includes(t.id)).flatMap((t) => t.tables))];
  const missing = needed.filter((t) => !tables[t]);
  useEffect(() => {
    if (!missing.length) return;
    let current = true;
    void Promise.all(missing.map(async (t) => [t, await getApi().db.list<BaseRow>(t)] as const)).then((rows) => current && setTables((all) => ({ ...all, ...Object.fromEntries(rows) })));
    return () => void (current = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing.join()]);

  const ready = asked !== '' && missing.length === 0;
  const { data, prompt } = useMemo(() => {
    const now = new Date();
    const found = gatherAsk(ready ? topics : [], (table) => tables[table] ?? [], now);
    return { data: found, prompt: askPrompt(asked, found, now) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, ready, topics.join(), tables]);
  const toggle = (id: AskTopicId) => {
    setPicked(topics.includes(id) ? topics.filter((t) => t !== id) : [...topics, id]);
    setAnswer(null);
  };
  const open = (record: AskRecord) => {
    const focus = useUiFocusStore.getState();
    if (record.section === 'notes') focus.setNoteFocus(record.id);
    if (record.section === 'goals' && record.text.startsWith('goal |')) focus.setGoalFocus(record.id);
    if (record.section === 'calendar' && record.text.startsWith('event |')) focus.setEventFocus(record.id);
    onClose();
    onNavigate(record.section);
  };

  return (
    <Dialog open onClose={onClose} title="Ask your life" className="max-w-xl" savesAsYouGo>
      <div className="space-y-4">
        <Input
          autoFocus
          value={question}
          onChange={(e) => {
            setQuestion(e.target.value);
            setAnswer(null);
          }}
          placeholder="Ask about your tasks, money, habits, books…"
          aria-label="Your question"
        />
        {!asked && (
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((e) => (
              <button key={e} onClick={() => setQuestion(e)} className="rounded-full border border-border px-3 py-1.5 text-xs text-muted hover:border-primary hover:text-foreground">
                {e}
              </button>
            ))}
          </div>
        )}
        {asked && (
          <div>
            <p className="mb-1.5 text-xs text-muted">Look in</p>
            <div className="flex flex-wrap gap-1.5">
              {ASK_TOPICS.map((t) => {
                const on = topics.includes(t.id);
                const count = data.counts.find((c) => c.topic === t.id);
                return (
                  <button
                    key={t.id}
                    aria-pressed={on}
                    onClick={() => toggle(t.id)}
                    className={clsx('rounded-full border px-3 py-1.5 text-xs', on ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted hover:text-foreground')}
                  >
                    {t.label}
                    {on && count && ` ${count.included < count.total ? `${count.included} of ${count.total}` : count.total}`}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {answer && (
          <div className="space-y-3 rounded-xl bg-background p-4">
            <p className="private select-text whitespace-pre-wrap text-sm leading-relaxed">{answer.text}</p>
            {answer.used.length > 0 && (
              <div className="border-t border-border pt-2">
                <p className="mb-1 text-xs text-muted">Based on</p>
                {(showAll ? answer.used : answer.used.slice(0, SHOWN)).map((r) => {
                  const { icon: Icon, text } = sectionMeta(r.section);
                  return (
                    <button key={r.id} onClick={() => open(r)} className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left text-xs hover:bg-surface">
                      <Icon size={13} className={clsx('shrink-0', text)} />
                      <span className="private min-w-0 truncate">{r.text.split(' | ').slice(1).join(', ')}</span>
                    </button>
                  );
                })}
                {!showAll && answer.used.length > SHOWN && (
                  <button onClick={() => setShowAll(true)} className="px-1.5 py-1 text-xs text-primary">
                    Show {answer.used.length - SHOWN} more
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {asked && (
          <AiRequest
            prompt={prompt}
            label={answer ? 'Ask again' : 'Ask'}
            disabled={!ready || topics.length === 0}
            onAnswer={(text) => {
              const read = readAskAnswer(text, data, currency);
              setAnswer(read);
              setShowAll(false);
              return !!read;
            }}
          />
        )}
      </div>
    </Dialog>
  );
}

/** Mounted once per app; opened from anywhere with `openAsk()`. */
export function AskHost({ onNavigate }: { onNavigate: (s: ToggleableSectionId) => void }) {
  const { asking, closeAsk } = useQuickAddStore();
  return asking === null ? null : <AskDialog initial={asking} onClose={closeAsk} onNavigate={onNavigate} />;
}
