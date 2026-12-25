import { describe, expect, it } from 'vitest';
import { askPrompt, ASK_LIMIT, breakdownPrompt, chapterAt, gatherAsk, parseLenientJson, readAskAnswer, readBreakdown, summaryPrompt, topicsFor, weekPrompt, type BaseRow, type Goal } from './index';

const now = new Date(2026, 9, 14, 12);
const row = (id: string, extra: object) => ({ id, createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z', deletedAt: null, ...extra }) as BaseRow;

describe('asking about your own records', () => {
  it('picks the records a question needs, and keeps private ones out unless asked', () => {
    expect(topicsFor('What did I spend on food?')).toEqual(['money']);
    expect(topicsFor("What's overdue?")).toEqual(['tasks']);
    expect(topicsFor('Who should I call?')).toContain('people');
    expect(topicsFor('Hello there')).toEqual(['tasks', 'goals', 'events']);
  });

  const tables: Record<string, BaseRow[]> = {
    savingsEntries: [
      row('a', { type: 'expense', amount: 120.5, date: '2026-10-02', note: 'Food' }),
      row('b', { type: 'expense', amount: 79.5, date: '2026-10-05', note: 'Food: lunch' }),
      row('c', { type: 'add', amount: 5000, date: '2026-10-06', note: 'Salary' }),
    ],
    people: [row('p', { name: 'Sana', relation: 'friend', phone: '0300-1234567', email: 'sana@example.com' })],
    tasks: [row('t', { title: 'Renew\npassport', status: 'todo', dueDate: '2026-10-10', priority: 'high' })],
  };
  const rows = (t: string) => tables[t] ?? [];

  it('adds money up itself instead of trusting the AI', () => {
    const data = gatherAsk(['money'], rows, now);
    const food = data.records.map((r, i) => (r.text.includes('Food') ? i + 1 : 0)).filter(Boolean);
    const answer = readAskAnswer(`Sure: {"answer": "You spent {total} on food.", "used": [${food}, 99]}`, data, 'USD')!;
    expect(answer.text).toContain('200');
    expect(answer.used.map((r) => r.id).sort()).toEqual(['a', 'b']);
  });

  it('never sends phone numbers or email addresses', () => {
    const prompt = askPrompt('Who?', gatherAsk(['people'], rows, now), now);
    expect(prompt).toContain('Sana');
    expect(prompt).not.toMatch(/0300|sana@/);
  });

  it('keeps each record on one line and marks what is overdue', () => {
    expect(gatherAsk(['tasks'], rows, now).records[0].text).toBe('task | Renew passport | todo | due 2026-10-10 | OVERDUE | high priority');
  });

  it('limits how much is sent, and says so', () => {
    const many = Array.from({ length: ASK_LIMIT + 5 }, (_, i) => row(`m${i}`, { type: 'expense', amount: 1, date: '2026-10-02', note: '' }));
    const data = gatherAsk(['money'], () => many, now);
    expect(data.records).toHaveLength(ASK_LIMIT);
    expect(askPrompt('?', data, now)).toContain(`Only ${ASK_LIMIT} of ${ASK_LIMIT + 5}`);
  });

  it('refuses an answer it cannot read', () => {
    const data = gatherAsk(['money'], rows, now);
    expect(readAskAnswer('I am not sure.', data, 'USD')).toBeNull();
    expect(readAskAnswer('{"used": [1]}', data, 'USD')).toBeNull();
  });
});

describe('breaking a goal down', () => {
  it('mentions what is planned already and what the person adds', () => {
    const prompt = breakdownPrompt({ title: 'Run 10k', type: 'short-term', status: 'active' } as Goal, [], [], 'two evenings a week', '2026-10-14');
    expect(prompt).toContain('Run 10k');
    expect(prompt).toContain('two evenings a week');
  });
  it('reads the steps and drops what is not usable', () => {
    expect(readBreakdown('```json\n{milestones: [{title: "Start", tasks: ["Buy shoes", 3, " "]}, {tasks: []}]}\n```')).toEqual([{ title: 'Start', tasks: ['Buy shoes'] }]);
    expect(readBreakdown('no')).toBeNull();
    expect(readBreakdown('{"milestones": []}')).toBeNull();
  });
});

it('describes a week, with empty lists said plainly', () => {
  const prompt = weekPrompt({ from: '2026-10-12', to: '2026-10-14', finished: ['Essay'], overdue: [], goals: [], habits: [{ title: 'Read', done: 2, planned: 7 }], spent: '$20', spentBefore: '$45', wentWell: '', improve: '', notes: '' });
  expect(prompt).toContain('- Essay');
  expect(prompt).toContain('Tasks overdue:\n- none');
  expect(prompt).toContain('Read: 2 of 7');
});

it('fences the text to summarise', () => {
  expect(summaryPrompt('Deep Work', 'pages 1 to 3', 'Hello')).toContain('<text>\nHello\n</text>');
});

it('finds the chapter a page is in', () => {
  const chapters = [
    { title: 'Two', page: 20 },
    { title: 'One', page: 5 },
  ];
  expect(chapterAt(chapters, 12, 90)).toEqual({ title: 'One', from: 5, to: 19 });
  expect(chapterAt(chapters, 50, 90)).toEqual({ title: 'Two', from: 20, to: 90 });
  expect(chapterAt(chapters, 2, 90)).toBeNull();
});

it('repairs loose JSON without touching text values', () => {
  expect(parseLenientJson('[{index: 1, note: "Note, foo: bar"}]')).toEqual([{ index: 1, note: 'Note, foo: bar' }]);
});
