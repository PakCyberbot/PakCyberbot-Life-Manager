// Obsidian's Markdown as React elements. Nothing in a note is ever run or put in the page as HTML:
// marked only cuts the text into pieces, and tags in a note are left out.

import { createContext, Fragment, memo, useContext, useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, Bug, Check, CheckCircle2, ChevronRight, CircleHelp, FileText, Flame, Info, Lightbulb, List, Pencil, Quote, XCircle, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { Marked, type Token, type Tokens } from 'marked';
import { getApi } from '@life-manager/core';
import { isVaultNote, splitLongNote, splitProperties, vaultTitle } from '@life-manager/shared';

type Own = { type: string; raw: string; text: string; embed?: boolean; label?: string; tokens?: Token[] };

const inline = (name: string, start: RegExp, pattern: RegExp, make: (m: RegExpExecArray) => Omit<Own, 'type' | 'raw'>) => ({
  name,
  level: 'inline' as const,
  start: (src: string) => {
    const at = src.search(start);
    return at < 0 ? undefined : at;
  },
  tokenizer(src: string) {
    const m = pattern.exec(src);
    return m ? { type: name, raw: m[0], ...make(m) } : undefined;
  },
});

const marked = new Marked({
  gfm: true,
  breaks: true,
  extensions: [
    inline('wikilink', /!?\[\[/, /^(!?)\[\[([^\]\n|]*)(?:\|([^\]\n]*))?\]\]/, (m) => ({ text: m[2].trim(), embed: !!m[1], label: m[3]?.trim() })),
    inline('highlight', /==/, /^==(?=\S)([^\n]*?\S)==/, (m) => ({ text: m[1] })),
    inline('comment', /%%/, /^%%[\s\S]*?%%/, () => ({ text: '' })),
    inline('formula', /\$/, /^(?:\$\$([\s\S]+?)\$\$|\$([^\s$](?:[^$\n]*[^\s$])?)\$(?!\d))/, (m) => ({ text: (m[1] ?? m[2]).trim() })),
    inline('tag', /(?<=^|\s)#[\p{L}\d_/-]*[\p{L}_]/u, /^#[\p{L}\d_/-]*[\p{L}_][\p{L}\d_/-]*/u, (m) => ({ text: m[0] })),
  ],
});

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', mdash: '—', ndash: '–', hellip: '…', rarr: '→', larr: '←' };
const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name] ?? all;
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

interface Reading {
  file: string;
  /** What a link points at, or null if there's no such file. */
  find: (link: string, from: string) => string | null;
  open: (file: string, heading?: string) => void;
  onTag: (tag: string) => void;
  depth: number;
}
const ReadingContext = createContext<Reading | null>(null);
const useReading = () => useContext(ReadingContext)!;

const PICTURE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i;
const mimeOf = (file: string) => {
  const extension = file.match(PICTURE)?.[1].toLowerCase();
  return `image/${extension === 'svg' ? 'svg+xml' : extension === 'jpg' ? 'jpeg' : extension === 'ico' ? 'x-icon' : extension}`;
};

function Picture({ file, alt, width }: { file: string; alt: string; width?: number }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    setSrc(undefined);
    void getApi()
      .vault!.readAsset(file)
      .then((data) => current && setSrc(data ? `data:${mimeOf(file)};base64,${data}` : null));
    return () => void (current = false);
  }, [file]);
  if (src === null) return <span className="text-sm text-muted">{alt || file} (couldn't be shown)</span>;
  if (!src) return <span className="inline-block h-24 w-40 animate-pulse rounded-lg bg-foreground/5" />;
  return <img src={src} alt={alt} style={width ? { width } : undefined} className="my-1 inline-block max-w-full rounded-lg" />;
}

function OpenLink({ to, heading, children }: { to: string; heading?: string; children: ReactNode }) {
  const { open } = useReading();
  return (
    <button type="button" onClick={() => open(to, heading)} title={to} className="inline text-left text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary">
      {children}
    </button>
  );
}

/** Another note shown inside this one. */
function NoteInside({ file, heading }: { file: string; heading?: string }) {
  const reading = useReading();
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void getApi()
      .vault!.read(file)
      .then((note) => current && setText(note ? splitLongNote(splitProperties(note.text).body)[0] : ''));
    return () => void (current = false);
  }, [file]);
  return (
    <span className="my-2 block rounded-xl border border-border bg-background/60 p-4">
      <span className="mb-2 block text-xs">
        <OpenLink to={file} heading={heading}>
          {vaultTitle(file)}
        </OpenLink>
      </span>
      {text !== null && (
        <ReadingContext.Provider value={{ ...reading, file, depth: reading.depth + 1 }}>
          <Blocks tokens={section(marked.lexer(text), heading)} />
        </ReadingContext.Provider>
      )}
    </span>
  );
}

/** Only the part under one heading, for `![[Note#Heading]]`. */
function section(tokens: Token[], heading?: string): Token[] {
  if (!heading) return tokens;
  const from = tokens.findIndex((t) => t.type === 'heading' && headingKey((t as Tokens.Heading).text) === headingKey(heading));
  if (from < 0) return tokens;
  const depth = (tokens[from] as Tokens.Heading).depth;
  const length = tokens.slice(from + 1).findIndex((t) => t.type === 'heading' && (t as Tokens.Heading).depth <= depth);
  return length < 0 ? tokens.slice(from) : tokens.slice(from, from + 1 + length);
}

const headingOf = (link: string) => link.match(/#([^^#][^#]*)$/)?.[1];
export const headingKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function WikiLink({ token }: { token: Own }) {
  const { file, find, depth } = useReading();
  const target = find(token.text, file);
  const heading = headingOf(token.text);
  const size = token.label?.match(/^(\d+)(?:x\d+)?$/)?.[1];
  const label = (!size && token.label) || token.text.replace(/^#/, '').replace(/#\^?/g, ' › ').replace(/\.md$/i, '');
  if (!target) return <span title="There's no such note" className="text-muted underline decoration-dashed underline-offset-2">{label}</span>;
  if (token.embed && PICTURE.test(target)) return <Picture file={target} alt={size ? '' : token.label ?? ''} width={size ? Number(size) : undefined} />;
  if (token.embed && isVaultNote(target) && depth < 2 && target !== file) return <NoteInside file={target} heading={heading} />;
  return (
    <OpenLink to={target} heading={heading}>
      {!isVaultNote(target) && <FileText size={13} className="mr-1 inline align-[-2px]" />}
      {label}
    </OpenLink>
  );
}

function PlainLink({ href, title, children }: { href: string; title?: string | null; children: ReactNode }) {
  const { file, find } = useReading();
  if (/^(?:https?:\/\/|mailto:|tel:)/i.test(href)) {
    return (
      <button type="button" title={title ?? href} onClick={() => void getApi().system.openExternal(href)} className="inline break-words text-left text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary">
        {children}
      </button>
    );
  }
  const target = find(safeDecode(href), file);
  return target ? (
    <OpenLink to={target} heading={headingOf(safeDecode(href))}>
      {children}
    </OpenLink>
  ) : (
    <span title={href} className="underline decoration-dashed underline-offset-2">
      {children}
    </span>
  );
}

function safeDecode(href: string): string {
  try {
    return decodeURIComponent(href);
  } catch {
    return href;
  }
}

function Inline({ tokens }: { tokens: Token[] | undefined }): ReactNode {
  return <>{tokens?.map((t, i) => <InlineToken key={i} token={t} />)}</>;
}

function InlineToken({ token }: { token: Token }): ReactNode {
  const { file, find, onTag } = useReading();
  const t = token as Tokens.Generic;
  switch (t.type) {
    case 'text':
      return t.tokens ? <Inline tokens={t.tokens} /> : decode(t.text);
    case 'escape':
      return decode(t.text);
    case 'strong':
      return <strong className="font-semibold"><Inline tokens={t.tokens} /></strong>;
    case 'em':
      return <em><Inline tokens={t.tokens} /></em>;
    case 'del':
      return <s><Inline tokens={t.tokens} /></s>;
    case 'br':
      return <br />;
    case 'codespan':
    case 'formula':
      return <code className="rounded bg-foreground/10 px-1.5 py-0.5 font-mono text-[0.88em]">{t.type === 'formula' ? t.text : decode(t.text)}</code>;
    case 'highlight':
      return <mark className="rounded bg-amber-400/30 px-0.5 text-foreground">{decode(t.text)}</mark>;
    case 'tag':
      return (
        <button type="button" onClick={() => onTag(t.text)} className="rounded-full bg-primary/10 px-2 py-0.5 text-[0.85em] text-primary hover:bg-primary/20">
          {t.text}
        </button>
      );
    case 'wikilink':
      return <WikiLink token={token as unknown as Own} />;
    case 'link':
      return <PlainLink href={t.href} title={t.title}><Inline tokens={t.tokens} /></PlainLink>;
    case 'image': {
      const [alt, size] = String(t.text).split('|');
      // The app shows no pictures from the web, so a note can't tell a website it was opened.
      if (/^[a-z]+:/i.test(t.href)) return <PlainLink href={t.href}>{alt || 'Picture on the web'}</PlainLink>;
      const target = find(safeDecode(t.href), file);
      return target && PICTURE.test(target) ? <Picture file={target} alt={alt} width={Number(size) || undefined} /> : <span className="text-muted">{alt || t.href}</span>;
    }
    case 'html':
      return /^<br/i.test(t.text) ? <br /> : null;
    default:
      return null;
  }
}

const CALLOUTS: [RegExp, LucideIcon, string][] = [
  [/^(?:tip|hint|important)$/, Flame, 'text-teal-500 bg-teal-500/10'],
  [/^(?:success|check|done)$/, CheckCircle2, 'text-emerald-500 bg-emerald-500/10'],
  [/^(?:question|help|faq)$/, CircleHelp, 'text-amber-500 bg-amber-500/10'],
  [/^(?:warning|caution|attention)$/, AlertTriangle, 'text-amber-500 bg-amber-500/10'],
  [/^(?:failure|fail|missing|danger|error)$/, XCircle, 'text-red-500 bg-red-500/10'],
  [/^bug$/, Bug, 'text-red-500 bg-red-500/10'],
  [/^(?:abstract|summary|tldr|example)$/, List, 'text-violet-500 bg-violet-500/10'],
  [/^(?:quote|cite)$/, Quote, 'text-muted bg-foreground/5'],
  [/^todo$/, Check, 'text-blue-500 bg-blue-500/10'],
  [/^info$/, Info, 'text-blue-500 bg-blue-500/10'],
  [/^idea$/, Lightbulb, 'text-amber-500 bg-amber-500/10'],
];

function BlockQuote({ token }: { token: Tokens.Blockquote }) {
  const lines = token.raw.split('\n').map((l) => l.replace(/^ {0,3}> ?/, ''));
  const m = lines[0].match(/^\[!([\w-]+)[^\]]*\]([+-]?)\s*(.*)$/);
  if (!m) {
    return (
      <blockquote className="border-l-[3px] border-primary/40 pl-4 text-muted">
        <Blocks tokens={token.tokens} />
      </blockquote>
    );
  }
  const kind = m[1].toLowerCase();
  const [, Icon, tone] = CALLOUTS.find(([pattern]) => pattern.test(kind)) ?? [null, Pencil, 'text-blue-500 bg-blue-500/10'];
  const [ink, back] = tone.split(' ');
  const title = (
    <>
      <Icon size={16} className={clsx('shrink-0', ink)} />
      <span className={clsx('font-semibold', ink)}>{m[3] ? <Inline tokens={marked.Lexer.lexInline(m[3], marked.defaults)} /> : kind[0].toUpperCase() + kind.slice(1)}</span>
    </>
  );
  const rest = lines.slice(1).join('\n').trim();
  const body = rest && <div className="mt-2"><Blocks tokens={marked.lexer(rest)} /></div>;
  if (!m[2] || !body) return <div className={clsx('rounded-xl p-4', back)}><div className="flex items-center gap-2">{title}</div>{body}</div>;
  return (
    <details open={m[2] === '+'} className={clsx('group/callout rounded-xl p-4', back)}>
      <summary className="flex cursor-pointer list-none items-center gap-2">
        {title}
        <ChevronRight size={15} className="ml-auto text-muted transition-transform group-open/callout:rotate-90" />
      </summary>
      {body}
    </details>
  );
}

const HEADINGS = ['text-[1.7em] font-bold', 'text-[1.4em] font-bold', 'text-[1.2em] font-semibold', 'text-[1.07em] font-semibold', 'font-semibold', 'font-semibold text-muted'];

function Blocks({ tokens }: { tokens: Token[] }) {
  return <div className="space-y-3">{tokens.map((t, i) => <Block key={i} token={t} />)}</div>;
}

function Block({ token }: { token: Token }): ReactNode {
  const t = token as Tokens.Generic;
  switch (t.type) {
    case 'space':
    case 'def':
      return null;
    case 'heading': {
      const Tag = `h${Math.min(6, t.depth + 1)}` as 'h2';
      return <Tag data-heading={headingKey(t.text)} className={clsx('scroll-mt-4 !mt-6 leading-snug first:!mt-0', HEADINGS[t.depth - 1])}><Inline tokens={t.tokens} /></Tag>;
    }
    case 'paragraph':
      return <div><Inline tokens={t.tokens} /></div>;
    case 'text':
      return <span><Inline tokens={t.tokens ?? [token]} /></span>;
    case 'hr':
      return <hr className="!my-6 border-border" />;
    case 'blockquote':
      return <BlockQuote token={token as Tokens.Blockquote} />;
    case 'code':
      return (
        <div className="overflow-hidden rounded-xl border border-border bg-background">
          {t.lang && <p className="border-b border-border px-4 py-1.5 text-xs text-muted">{t.lang}</p>}
          <pre className="overflow-x-auto p-4 font-mono text-[0.88em] leading-relaxed">{t.text}</pre>
        </div>
      );
    case 'list': {
      const list = token as Tokens.List;
      const Tag = list.ordered ? 'ol' : 'ul';
      return (
        <Tag start={list.ordered ? Number(list.start) || 1 : undefined} className={clsx('space-y-1 pl-6', list.ordered ? 'list-decimal' : 'list-disc', 'marker:text-muted')}>
          {list.items.map((item, i) => {
            const parts = item.tokens.filter((x) => x.type !== 'checkbox');
            return (
              <li key={i} className={clsx(item.task && 'relative list-none')}>
                {item.task && (
                  <span role="img" aria-label={item.checked ? 'Done' : 'Not done'} className={clsx('absolute -left-6 top-[0.3em] flex h-[1.05em] w-[1.05em] items-center justify-center rounded border', item.checked ? 'border-primary bg-primary text-onPrimary' : 'border-muted')}>
                    {item.checked && <Check size={11} strokeWidth={3} />}
                  </span>
                )}
                <div className={clsx('space-y-1', item.task && item.checked && 'text-muted')}>
                  {parts.map((p, n) => <Block key={n} token={p} />)}
                </div>
              </li>
            );
          })}
        </Tag>
      );
    }
    case 'table': {
      const table = token as Tokens.Table;
      const cell = (c: Tokens.TableCell, i: number, Tag: 'th' | 'td') => (
        <Tag key={i} style={{ textAlign: c.align ?? 'left' }} className={clsx('px-3 py-2 align-top', Tag === 'th' && 'font-semibold')}>
          <Inline tokens={c.tokens} />
        </Tag>
      );
      return (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full border-collapse text-[0.95em]">
            <thead className="bg-background">
              <tr>{table.header.map((c, i) => cell(c, i, 'th'))}</tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i} className="border-t border-border">{r.map((c, n) => cell(c, n, 'td'))}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case 'html': {
      const text = decode(String(t.text).replace(/<!--[\s\S]*?-->|<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, '')).trim();
      return text ? <div className="whitespace-pre-line">{text}</div> : null;
    }
    default:
      return <Fragment><InlineToken token={token} /></Fragment>;
  }
}

/** The headings of a note, for jumping around in it. */
export function noteHeadings(body: string): { text: string; key: string; depth: number }[] {
  return marked
    .lexer(body)
    .filter((t): t is Tokens.Heading => t.type === 'heading')
    .map((t) => ({ text: t.text.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/[*_`=]/g, ''), key: headingKey(t.text), depth: t.depth }));
}

export const VaultMarkdown = memo(function VaultMarkdown({ body, ...reading }: Omit<Reading, 'depth'> & { body: string }) {
  return (
    <ReadingContext.Provider value={{ ...reading, depth: 0 }}>
      <Blocks tokens={marked.lexer(body)} />
    </ReadingContext.Provider>
  );
});
