import { useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { chapterAt, type Book } from '@life-manager/shared';
import { SummaryDialog } from '../ai/SummaryDialog';
import { Field, Input, Select } from '../components/ui/FormControls';

/** Without a table of contents, this many pages from the current one. */
const USUAL_PAGES = 15;

interface Chapter {
  title: string;
  page: number;
}

async function chaptersOf(pdf: PDFDocumentProxy): Promise<Chapter[]> {
  const chapters: Chapter[] = [];
  for (const item of (await pdf.getOutline()) ?? []) {
    try {
      const dest = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest;
      if (dest?.[0]) chapters.push({ title: item.title.trim(), page: (await pdf.getPageIndex(dest[0])) + 1 });
    } catch {
      // an entry that leads nowhere
    }
  }
  return chapters;
}

async function textOf(pdf: PDFDocumentProxy, from: number, to: number): Promise<string> {
  const pages: string[] = [];
  for (let n = from; n <= to; n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    pages.push(items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join(''));
  }
  return pages.join('\n\n').trim();
}

/** Summarises a chapter, or any run of pages. */
export function BookSummary({ book, pdf, page, onClose }: { book: Book; pdf: PDFDocumentProxy; page: number; onClose: () => void }) {
  const [chapters, setChapters] = useState<Chapter[] | null>(null);
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void chaptersOf(pdf)
      .catch(() => [])
      .then((found) => {
        if (!current) return;
        setChapters(found);
        setRange(chapterAt(found, page, pdf.numPages) ?? { from: page, to: Math.min(pdf.numPages, page + USUAL_PAGES - 1) });
      });
    return () => void (current = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf]);

  const valid = !!range && range.from >= 1 && range.to <= pdf.numPages && range.from <= range.to;
  useEffect(() => {
    setText(null);
    if (!valid) return;
    let current = true;
    // Typing a page number shouldn't read half the book on the way.
    const timer = setTimeout(() => {
      textOf(pdf, range.from, range.to).then(
        (t) => current && setText(t),
        () => current && setText('')
      );
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf, range?.from, range?.to]);

  const chapter = chapters?.find((c) => c.page === range?.from);
  const whole = chapter && range && chapterAt(chapters!, chapter.page, pdf.numPages)?.to === range.to ? chapter : null;
  const part = !range ? '' : whole ? `“${whole.title}”` : range.from === range.to ? `page ${range.from}` : `pages ${range.from} to ${range.to}`;
  return (
    <SummaryDialog title={book.title} part={part} text={text} link={{ type: 'book', id: book.id }} blocked={!valid} onClose={onClose}>
      {range && (
        <div className="flex flex-wrap items-end gap-3">
          {!!chapters?.length && (
            <Field label="Chapter" className="min-w-[12rem] flex-1">
              <Select
                value={whole ? String(chapters.indexOf(whole)) : ''}
                onChange={(e) => {
                  const picked = chapters[Number(e.target.value)];
                  if (e.target.value && picked) setRange(chapterAt(chapters, picked.page, pdf.numPages));
                }}
              >
                <option value="">Chosen pages</option>
                {chapters.map((c, i) => (
                  <option key={i} value={i}>
                    {c.title}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="From page" className="w-24">
            <Input type="number" min={1} max={pdf.numPages} value={range.from || ''} onChange={(e) => setRange({ ...range, from: Number(e.target.value) })} />
          </Field>
          <Field label="To page" className="w-24">
            <Input type="number" min={1} max={pdf.numPages} value={range.to || ''} onChange={(e) => setRange({ ...range, to: Number(e.target.value) })} />
          </Field>
        </div>
      )}
      {range && !valid && <p className="text-sm text-red-500">Choose pages between 1 and {pdf.numPages}.</p>}
    </SummaryDialog>
  );
}
