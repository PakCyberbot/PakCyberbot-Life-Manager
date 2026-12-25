import { useEffect, useState } from 'react';
import { Check, ExternalLink, Sparkles, X } from 'lucide-react';
import clsx from 'clsx';
import { getApi, useWebLinksStore } from '@life-manager/core';
import { parseArticle, type ArticleBlock, type WebLink } from '@life-manager/shared';
import { Button } from '../components/ui/Button';
import { useBackButton } from '../components/ui/Dialog';
import { SummaryDialog } from '../ai/SummaryDialog';
import { useRemembered } from '../lib/useRemembered';

const SIZES = ['small', 'medium', 'large', 'larger'] as const;
const TEXT_SIZE = { small: 'text-[15px]', medium: 'text-[17px]', large: 'text-[20px]', larger: 'text-[24px]' };

const BLOCK_CLASS: Record<ArticleBlock['kind'], string> = {
  heading: 'pt-4 text-[1.2em] font-semibold leading-snug',
  text: '',
  item: 'relative pl-5 before:absolute before:left-1 before:content-["•"]',
  quote: 'border-l-2 border-border pl-4 text-muted',
  code: 'overflow-x-auto whitespace-pre rounded-lg bg-surface p-3 font-mono text-[0.8em]',
};

/** A saved web page as clean text. Works offline. */
export function ArticleReader({ link, onClose }: { link: WebLink; onClose: () => void }) {
  const [size, setSize] = useRemembered<(typeof SIZES)[number]>('articleSize', 'medium', [...SIZES]);
  const [summarising, setSummarising] = useState(false);
  const { updateWebLink } = useWebLinksStore();
  const article = parseArticle(link.article);
  useBackButton(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role=dialog]')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  if (!article) return null;
  const step = (by: number) => setSize(SIZES[Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(size) + by))]);
  const tool = 'rounded-lg p-2 text-muted hover:bg-background hover:text-foreground disabled:opacity-30';
  let host = link.url;
  try {
    host = new URL(link.url).hostname.replace(/^www\./, '');
  } catch {
    // shown as it was typed
  }

  return (
    <div className="fixed inset-0 z-50 !m-0 flex flex-col bg-background pt-[env(safe-area-inset-top)]">
      <div className="flex items-center gap-1 border-b border-border bg-surface px-2 py-1">
        <button onClick={onClose} aria-label="Close" title="Close" className={tool}>
          <X size={18} />
        </button>
        <p className="min-w-0 flex-1 truncate text-sm text-muted">{host}</p>
        <button onClick={() => step(-1)} disabled={size === 'small'} aria-label="Smaller text" title="Smaller text" className={clsx(tool, 'w-9 text-xs font-semibold')}>
          A
        </button>
        <button onClick={() => step(1)} disabled={size === 'larger'} aria-label="Larger text" title="Larger text" className={clsx(tool, 'w-9 text-lg font-semibold leading-none')}>
          A
        </button>
        <button onClick={() => setSummarising(true)} aria-label="Summarise" title="Summarise" className={tool}>
          <Sparkles size={17} />
        </button>
        <button onClick={() => void getApi().system.openExternal(link.url)} aria-label="Open the original page" title="Open the original page" className={tool}>
          <ExternalLink size={17} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <article className={clsx('mx-auto max-w-2xl select-text space-y-4 px-5 py-8 leading-relaxed [overflow-wrap:anywhere]', TEXT_SIZE[size])}>
          <header className="pb-2">
            <h1 className="text-[1.6em] font-semibold leading-tight">{link.title || article.title}</h1>
            <p className="mt-2 text-sm text-muted">
              {[article.byline, link.minutes && `${link.minutes} min read`].filter(Boolean).join(' · ')}
            </p>
          </header>
          {article.blocks.map((b, i) => (
            <div key={i} className={BLOCK_CLASS[b.kind]}>
              {b.text}
            </div>
          ))}
          {link.status !== 'explored' && (
            <div className="pt-6">
              <Button
                onClick={() => {
                  void updateWebLink(link.id, { status: 'explored' });
                  onClose();
                }}
              >
                <Check size={15} /> Finished reading
              </Button>
            </div>
          )}
        </article>
      </div>
      {summarising && (
        <SummaryDialog
          title={link.title || article.title}
          part="the article"
          text={article.blocks.map((b) => (b.kind === 'item' ? `- ${b.text}` : b.text)).join('\n\n')}
          source={link.url}
          onClose={() => setSummarising(false)}
        />
      )}
    </div>
  );
}
