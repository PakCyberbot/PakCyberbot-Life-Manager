import { type ReactNode, useState } from 'react';
import { Copy, NotebookPen } from 'lucide-react';
import { showToast, useNotesStore } from '@life-manager/core';
import { SUMMARY_LIMIT, summaryPrompt, type NoteLink } from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { AiRequest } from './AiRequest';

/** Summarises some text and offers to keep the result as a note. */
export function SummaryDialog({
  title,
  part,
  text,
  link,
  source,
  blocked = false,
  children,
  onClose,
}: {
  title: string;
  /** "pages 12 to 30", "the article". */
  part: string;
  /** Null while it's still being read. */
  text: string | null;
  link?: NoteLink;
  /** An address to keep under the note. */
  source?: string;
  /** The choice above isn't usable yet. */
  blocked?: boolean;
  /** Choices above the button. */
  children?: ReactNode;
  onClose: () => void;
}) {
  const [summary, setSummary] = useState<{ part: string; text: string } | null>(null);
  const tooLong = !!text && text.length > SUMMARY_LIMIT;
  const save = async () => {
    await useNotesStore.getState().add({ title: `${title}: summary of ${summary!.part}`, body: summary!.text + (source ? `\n\n${source}` : ''), links: JSON.stringify(link ? [link] : []), pinned: 0 });
    showToast('Saved in Notes.', { tone: 'success' });
    onClose();
  };
  return (
    <Dialog open onClose={onClose} title="Summarise" className="max-w-xl" savesAsYouGo>
      <div className="space-y-4">
        {children}
        {summary && (
          <div className="space-y-3 rounded-xl bg-background p-4">
            <p className="text-xs text-muted">Summary of {summary.part}</p>
            <p className="select-text whitespace-pre-wrap text-sm leading-relaxed">{summary.text}</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void save()}>
                <NotebookPen size={14} /> Save as a note
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(summary.text);
                  showToast('Summary copied.', { tone: 'success' });
                }}
              >
                <Copy size={14} /> Copy
              </Button>
            </div>
          </div>
        )}
        {!blocked && text === null && <p className="text-sm text-muted">Reading the pages…</p>}
        {!blocked && text === '' && <p className="text-sm text-muted">There is no text here to summarise. Scanned pages are only pictures.</p>}
        {!blocked && tooLong && <p className="text-sm text-muted">That is too much for one summary. Choose fewer pages: about {Math.round((SUMMARY_LIMIT / text!.length) * 100)}% of this fits.</p>}
        {!blocked && !!text && !tooLong && (
          <AiRequest
            prompt={summaryPrompt(title, part, text)}
            label={summary ? 'Summarise again' : 'Summarise'}
            onAnswer={(reply) => setSummary({ part, text: reply.trim() })}
          />
        )}
      </div>
    </Dialog>
  );
}
