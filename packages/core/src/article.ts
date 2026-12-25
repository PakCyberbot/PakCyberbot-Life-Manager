import type { ArticleBlock, SavedArticle } from '@life-manager/shared';

const KIND: Record<string, ArticleBlock['kind']> = {
  H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading', H6: 'heading',
  P: 'text', TR: 'text', DT: 'text', DD: 'text', LI: 'item', BLOCKQUOTE: 'quote', PRE: 'code',
};
const SKIP = new Set(['FIGCAPTION', 'BUTTON', 'SCRIPT', 'STYLE', 'SVG', 'IFRAME', 'FORM']);
const BLOCKS = `${Object.keys(KIND).join(',')},div,section,article,ul,ol,table,figure`;

function readBlocks(root: Element): ArticleBlock[] {
  const out: ArticleBlock[] = [];
  const push = (kind: ArticleBlock['kind'], raw: string) => {
    const text = kind === 'code' ? raw.replace(/^\n+|\s+$/g, '') : raw.replace(/\s+/g, ' ').trim();
    if (text) out.push({ kind, text });
  };
  const visit = (el: Element) => {
    if (SKIP.has(el.tagName.toUpperCase())) return;
    const kind = KIND[el.tagName];
    if (kind === 'item') {
      const own = el.cloneNode(true) as Element;
      own.querySelectorAll('ul,ol').forEach((l) => l.remove());
      push('item', own.textContent ?? '');
      el.querySelectorAll(':scope > ul, :scope > ol').forEach(visit);
    } else if (kind) push(kind, el.tagName === 'TR' ? [...el.children].map((c) => c.textContent?.trim()).filter(Boolean).join(' | ') : el.textContent ?? '');
    else if (!el.querySelector(BLOCKS)) push('text', el.textContent ?? '');
    else {
      for (const child of el.childNodes) {
        if (child.nodeType === 1) visit(child as Element);
        else if (child.nodeType === 3) push('text', child.textContent ?? '');
      }
    }
  };
  visit(root);
  return out;
}

/** The readable part of a web page as plain text blocks, without menus, adverts, pictures or any
 * markup of its own, or null if the page has no article. */
export async function extractArticle(html: string): Promise<SavedArticle | null> {
  const { Readability } = await import('@mozilla/readability');
  // A document made this way never runs scripts or loads anything.
  const parser = new DOMParser();
  const found = new Readability(parser.parseFromString(html, 'text/html')).parse();
  if (!found?.content) return null;
  const blocks = readBlocks(parser.parseFromString(found.content, 'text/html').body);
  const length = blocks.reduce((n, b) => n + b.text.length, 0);
  return length < 400 ? null : { title: found.title?.trim() || '', byline: found.byline?.trim() || null, blocks };
}
