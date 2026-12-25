import { describe, expect, it } from 'vitest';
import { buildVaultTree, countVaultNotes, createVaultLinks, splitLongNote, splitProperties } from './index';

const files = ['Home.md', 'Work/Plan 10.md', 'Work/Plan 2.md', 'Work/img/a.png', 'Archive/Old/Home.md', 'Archive/Deep/Er/Only.md', 'v1.2.md'];

describe('vault', () => {
  it('sorts folders and notes the way people count', () => {
    const tree = buildVaultTree(files, ['Empty', 'Work/img']);
    expect(tree.folders.map((f) => f.name)).toEqual(['Archive', 'Empty', 'Work']);
    expect(tree.folders[2]).toMatchObject({ path: 'Work', files: ['Work/Plan 2.md', 'Work/Plan 10.md'], folders: [{ path: 'Work/img' }] });
    expect(countVaultNotes(tree)).toBe(6);
  });

  it.each([
    ['Plan 2', 'Home.md', 'Work/Plan 2.md'],
    ['plan 2#Heading', 'Home.md', 'Work/Plan 2.md'],
    ['Home', 'Work/Plan 2.md', 'Home.md'],
    ['Old/Home', 'Home.md', 'Archive/Old/Home.md'],
    ['a.png', 'Home.md', 'Work/img/a.png'],
    ['img/a.png', 'Work/Plan 2.md', 'Work/img/a.png'],
    ['../Home.md', 'Work/Plan 2.md', 'Home.md'],
    ['v1.2', 'Home.md', 'v1.2.md'],
    ['#Here', 'Home.md', 'Home.md'],
    ['Nowhere', 'Home.md', null],
    ['', 'Home.md', null],
  ])('link %j in %s', (link, from, to) => expect(createVaultLinks(files)(link, from)).toBe(to));

  it('cuts long notes without losing text or breaking code blocks', () => {
    expect(splitLongNote('short')).toEqual(['short']);
    const text = Array.from({ length: 50 }, (_, i) => `Paragraph ${i}\n\`\`\`\ncode\n\nmore\n\`\`\`\n`).join('\n');
    const parts = splitLongNote(text, 200);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.join('\n')).toBe(text);
    for (const p of parts) expect(p.split('```').length % 2).toBe(1);
    expect(splitLongNote('x'.repeat(1000), 200).every((p) => p.length <= 300)).toBe(true);
  });

  it('reads properties and leaves other text alone', () => {
    expect(splitProperties('---\ntitle: "A: b"\ntags: [x, y]\naliases:\n  - One\n  - Two\nempty:\n---\n# Hi')).toEqual({
      properties: [{ name: 'title', values: ['A: b'] }, { name: 'tags', values: ['x', 'y'] }, { name: 'aliases', values: ['One', 'Two'] }],
      body: '# Hi',
    });
    expect(splitProperties('---\r\na: 1\r\n---\r\nx')).toEqual({ properties: [{ name: 'a', values: ['1'] }], body: 'x' });
    expect(splitProperties('text\n---\nmore').body).toBe('text\n---\nmore');
    expect(splitProperties('---\nnever closed').properties).toEqual([]);
  });
});
