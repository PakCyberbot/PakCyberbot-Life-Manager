import { Fragment, type ReactNode } from 'react';
import clsx from 'clsx';

// A small, dependency-free Markdown renderer for mind-map text ideas and shape labels — enough for
// structured notes on a canvas, not a full CommonMark engine (same "hand-rolled over a dependency"
// call as quoteMarkdown.tsx, which this extends with block syntax). Builds real React nodes, never
// dangerouslySetInnerHTML.
//
// Blocks: # / ## / ### headings, - * + bullets, 1. / 1) numbered items, - [ ] / - [x] checklist
// items, > quotes, --- rules, blank-line spacing. Inline: **bold**/__bold__, *italic*/_italic_,
// ~~strike~~, `code`, [text](url) and bare http(s) URLs.
//
// Links render as <span data-url> rather than <a href>: an anchor click inside Electron would
// navigate the whole app window away. The editor's own pointer handler opens `data-url` targets
// externally instead (and in the read-only viewer, a tap does).

// Underscore emphasis only counts at word boundaries (the lookarounds), so snake_case_names and
// file_names_like_this stay plain text instead of turning into italics.
const INLINE_PATTERN =
  /(\*\*[^*]+?\*\*|(?<!\w)__[^_]+?__(?!\w)|~~[^~]+?~~|`[^`]+?`|\[[^\]]+\]\([^)\s]+\)|https?:\/\/[^\s)]+|\*[^*\s][^*]*?\*|(?<!\w)_[^_\s][^_]*?_(?!\w))/g;

function toUrl(raw: string): string {
  return /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
}

function LinkSpan({ url, children }: { url: string; children: ReactNode }) {
  return (
    <span data-url={toUrl(url)} title={url} className="cursor-pointer text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary">
      {children}
    </span>
  );
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  if (!text) return [];
  return text
    .split(INLINE_PATTERN)
    .filter((part) => part !== '')
    .map((part, i) => {
      const key = `${keyPrefix}-${i}`;
      if (/^\*\*[^*]+\*\*$/.test(part) || /^__[^_]+__$/.test(part)) return <strong key={key}>{renderInline(part.slice(2, -2), key)}</strong>;
      if (/^~~[^~]+~~$/.test(part)) return <s key={key}>{renderInline(part.slice(2, -2), key)}</s>;
      if (/^`[^`]+`$/.test(part)) {
        return (
          <code key={key} className="rounded bg-foreground/10 px-1 font-mono text-[0.88em]">
            {part.slice(1, -1)}
          </code>
        );
      }
      const md = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (md) {
        return (
          <LinkSpan key={key} url={md[2]}>
            {renderInline(md[1], key)}
          </LinkSpan>
        );
      }
      if (/^https?:\/\//.test(part)) {
        // "see https://example.com." — the sentence's own punctuation isn't part of the URL.
        const [, url, trailing] = part.match(/^(.*?)([.,;:!?'"]*)$/) ?? [part, part, ''];
        return (
          <Fragment key={key}>
            <LinkSpan url={url}>{url}</LinkSpan>
            {trailing}
          </Fragment>
        );
      }
      if (/^\*[^*\s][^*]*\*$/.test(part) || /^_[^_\s][^_]*_$/.test(part)) return <em key={key}>{renderInline(part.slice(1, -1), key)}</em>;
      return <Fragment key={key}>{part}</Fragment>;
    });
}

type ListItem = { content: ReactNode; checked?: boolean };

/** True when the text uses any block-level structure (more than one line, a heading, a list…) —
 * such text reads better left-aligned than centered in its box. */
export function isRichText(text: string | undefined | null): boolean {
  if (!text) return false;
  return /\n/.test(text.trim()) || /^\s*(#{1,3}\s|[-*+]\s|\d+[.)]\s|>\s?)/.test(text);
}

export function renderMindMapMarkdown(text: string): ReactNode {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; start: number; items: ListItem[] } | null = null;

  const flushList = () => {
    if (!list) return;
    const { ordered, start, items } = list;
    const key = `list-${blocks.length}`;
    const isChecklist = items.every((it) => it.checked !== undefined);
    if (isChecklist) {
      blocks.push(
        <ul key={key} className="space-y-0.5 text-left">
          {items.map((it, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <span
                className={clsx(
                  'mt-[0.2em] flex h-[0.95em] w-[0.95em] shrink-0 items-center justify-center rounded-[3px] border text-[0.7em] leading-none',
                  it.checked ? 'border-primary bg-primary text-onPrimary' : 'border-muted'
                )}
              >
                {it.checked ? '✓' : ''}
              </span>
              <span className={clsx('min-w-0', it.checked && 'text-muted line-through')}>{it.content}</span>
            </li>
          ))}
        </ul>
      );
    } else if (ordered) {
      blocks.push(
        <ol key={key} start={start} className="list-decimal space-y-0.5 pl-[1.4em] text-left">
          {items.map((it, i) => (
            <li key={i}>{it.content}</li>
          ))}
        </ol>
      );
    } else {
      blocks.push(
        <ul key={key} className="list-disc space-y-0.5 pl-[1.3em] text-left">
          {items.map((it, i) => (
            <li key={i}>{it.content}</li>
          ))}
        </ul>
      );
    }
    list = null;
  };

  const pushItem = (ordered: boolean, item: ListItem, start = 1) => {
    if (!list || list.ordered !== ordered) {
      flushList();
      list = { ordered, start, items: [] };
    }
    list.items.push(item);
  };

  text.split('\n').forEach((line, i) => {
    const key = `b-${i}`;
    let m: RegExpMatchArray | null;

    // Checked before list items — "* * *" would otherwise read as a bullet.
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushList();
      blocks.push(<hr key={key} className="my-1 border-border" />);
      return;
    }
    if ((m = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/))) {
      pushItem(false, { content: renderInline(m[2], key), checked: m[1].toLowerCase() === 'x' });
      return;
    }
    if ((m = line.match(/^\s*[-*+]\s+(.*)$/))) {
      pushItem(false, { content: renderInline(m[1], key) });
      return;
    }
    if ((m = line.match(/^\s*(\d+)[.)]\s+(.*)$/))) {
      pushItem(true, { content: renderInline(m[2], key) }, Number(m[1]));
      return;
    }
    flushList();

    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      const level = m[1].length;
      blocks.push(
        <div
          key={key}
          className={clsx(
            'leading-tight',
            level === 1 && 'text-[1.6em] font-bold',
            level === 2 && 'text-[1.3em] font-semibold',
            level === 3 && 'text-[1.12em] font-semibold'
          )}
        >
          {renderInline(m[2], key)}
        </div>
      );
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      blocks.push(
        <div key={key} className="border-l-2 border-primary/50 pl-2 text-left italic text-muted">
          {renderInline(m[1], key)}
        </div>
      );
    } else if (!line.trim()) {
      blocks.push(<div key={key} className="h-[0.6em]" />);
    } else {
      blocks.push(<div key={key}>{renderInline(line, key)}</div>);
    }
  });
  flushList();

  return <div className="space-y-[0.15em]">{blocks}</div>;
}

/** A one-line, markup-free version of the first non-empty line — for list previews/thumbnails. */
export function plainFirstLine(text: string | undefined | null): string {
  const line = (text ?? '').split('\n').find((l) => l.trim()) ?? '';
  return line
    .replace(/^\s*(#{1,6}\s+|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+|>\s?)/, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\s)[*_]([^*_]+)[*_]/g, '$1$2')
    .trim();
}
