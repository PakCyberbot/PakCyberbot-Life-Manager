import { describe, expect, it } from 'vitest';
import { parseQuick } from './index';

// Wednesday 11 March 2026, 10:00.
const now = new Date(2026, 2, 11, 10, 0);
const p = (s: string) => parseQuick(s, now);

describe('parseQuick', () => {
  it.each([
    ['dentist tuesday 5pm', 'dentist', '2026-03-17', '17:00'],
    ['Dentist on Tuesday at 5:30 pm', 'Dentist', '2026-03-17', '17:30'],
    ['team call tomorrow 14:00', 'team call', '2026-03-12', '14:00'],
    ['call mum 9am', 'call mum', '2026-03-12', '09:00'],
    ['call mum 9pm', 'call mum', '2026-03-11', '21:00'],
    ['lunch with Ali 15 Jan at noon', 'lunch with Ali', '2027-01-15', '12:00'],
    ['exam Mar 20, 9am', 'exam', '2026-03-20', '09:00'],
    ['standup wednesday 9am', 'standup', '2026-03-18', '09:00'],
  ])('event: %s', (text, title, date, time) => {
    expect(p(text)).toMatchObject({ kind: 'event', title, date, time });
  });

  it('reads time ranges', () => {
    expect(p('workshop friday 3-5pm')).toMatchObject({ title: 'workshop', date: '2026-03-13', time: '15:00', endTime: '17:00' });
    expect(p('shift 11-1pm tomorrow')).toMatchObject({ time: '11:00', endTime: '13:00' });
    expect(p('meeting from 9:00 to 10:30 tomorrow')).toMatchObject({ title: 'meeting', time: '09:00', endTime: '10:30' });
  });

  it.each([
    ['buy milk', 'buy milk', null],
    ['submit report by friday', 'submit report', '2026-03-13'],
    ['renew passport in 2 weeks', 'renew passport', '2026-03-25'],
    ['pay rent 1 april', 'pay rent', '2026-04-01'],
    ['sat with Ali to plan', 'sat with Ali to plan', null],
    ['read 20 pages', 'read 20 pages', null],
    ['buy 2 eggs', 'buy 2 eggs', null],
    ['10 pushups', '10 pushups', null],
    ['watch May the 4th', 'watch May the 4th', null],
  ])('task: %s', (text, title, date) => {
    expect(p(text)).toMatchObject({ kind: 'task', title, date });
  });

  it.each([
    ['500 groceries', 500, 'expense', 'groceries'],
    ['spent 1,250 on food', 1250, 'expense', 'food'],
    ['+2000 salary', 2000, 'add', 'salary'],
    ['received 5k from client', 5000, 'add', 'client'],
    ['$12.50 coffee', 12.5, 'expense', 'coffee'],
    ['spent 300 on fuel yesterday’s trip', 300, 'expense', 'fuel yesterday’s trip'],
  ])('money: %s', (text, amount, moneyType, title) => {
    expect(p(text)).toMatchObject({ kind: 'money', amount, moneyType, title });
  });

  it.each([
    ['lent Ali 5000 return friday', 'lent', 'Ali', 5000, '2026-03-13', ''],
    ['lent 5k to Ali Raza until 5 April', 'lent', 'Ali Raza', 5000, '2026-04-05', ''],
    ['Ali borrowed 700 from me for books', 'lent', 'Ali', 700, null, 'books'],
    ['Ali owes me 300', 'lent', 'Ali', 300, null, ''],
    ['borrowed 2,000 from Sara till 5 apr for rent', 'borrowed', 'Sara', 2000, '2026-04-05', 'rent'],
    ['I borrowed from Sara 2000 will return in 2 weeks', 'borrowed', 'Sara', 2000, '2026-03-25', ''],
    ['Sara lent me 900 due tomorrow', 'borrowed', 'Sara', 900, '2026-03-12', ''],
    ['i owe Sara 150', 'borrowed', 'Sara', 150, null, ''],
    ['borrowed 400', 'borrowed', null, 400, null, ''],
  ])('loan: %s', (text, moneyType, person, amount, date, title) => {
    expect(p(text)).toMatchObject({ kind: 'money', moneyType, person, amount, date, title });
  });

  it('a borrowed thing with no amount stays a task', () => {
    expect(p('return borrowed book to Ali friday')).toMatchObject({ kind: 'task', title: 'return borrowed book to Ali', person: null });
  });

  it('links, notes and priority', () => {
    expect(p('https://example.com/a?b=5pm good read')).toMatchObject({ kind: 'link', url: 'https://example.com/a?b=5pm', title: 'good read' });
    expect(p('note: idea for tuesday 5pm')).toMatchObject({ kind: 'note', title: 'idea for tuesday 5pm' });
    expect(p('fix the server tomorrow !!')).toMatchObject({ kind: 'task', priority: 'high', title: 'fix the server' });
  });

  it('an impossible date is left in the text', () => {
    expect(p('party 31 feb')).toMatchObject({ date: null, title: 'party 31 feb' });
  });
});
