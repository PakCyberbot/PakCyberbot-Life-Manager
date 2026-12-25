// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { extractArticle } from './article';

const para = (n: number) => `<p>Paragraph ${n}. ${'Reading is a skill that grows slowly, with practice, over many quiet evenings. '.repeat(4)}</p>`;

it('keeps the article and drops menus, scripts and markup', async () => {
  const html = `<html><head><title>On reading</title></head><body><nav><a href="/">Home</a> <a href="/x">Shop now</a></nav>
    <article><h1>On reading</h1>${para(1)}<h2>Why</h2>${para(2)}<ul><li>One <b>bold</b><ul><li>Nested</li></ul></li></ul>
    <blockquote><p>Quoted &lt;b&gt;</p></blockquote><pre>a = 1\n  b = 2</pre><script>alert(1)</script>${para(3)}</article></body></html>`;
  const article = await extractArticle(html);
  const has = (kind: string, text: string) => article!.blocks.some((b) => b.kind === kind && b.text.includes(text));
  expect(has('heading', 'Why')).toBe(true);
  expect(has('item', 'One bold')).toBe(true);
  expect(has('item', 'Nested')).toBe(true);
  expect(has('quote', 'Quoted <b>')).toBe(true);
  expect(has('code', 'a = 1\n  b = 2')).toBe(true);
  expect(JSON.stringify(article)).not.toMatch(/Shop now|alert/);
});

it('a page without an article gives nothing', async () => {
  expect(await extractArticle('<html><body><nav>Home</nav><p>Sign in</p></body></html>')).toBeNull();
});
