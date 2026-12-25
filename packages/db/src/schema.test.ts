import { describe, expect, it } from 'vitest';
import { COLUMN_MIGRATIONS, SCHEMA_STATEMENTS } from './schema';

// Real bug this would have caught: bookLocalFiles shipped with no deletedAt column, even though
// DataStore's generic list()/create() unconditionally assume every table has one (WHERE deletedAt
// IS NULL) — it broke Library's entire Books tab silently (see CLAUDE.md's "Real bug found in a
// later code-review pass" note). That bug was found by hand, once, after it already shipped. This
// test parses every CREATE TABLE statement in SCHEMA_STATEMENTS and asserts the same invariant
// generically, so the *next* table that forgets a required column fails a test instead of
// shipping — "settings" is the one documented exception (keyed by `key`, not `id`, with its own
// dedicated getSetting/setSetting methods that never go through generic list()/create()/etc.).

interface ParsedTable {
  name: string;
  columns: string[];
}

function parseTable(createStatement: string): ParsedTable {
  const nameMatch = createStatement.match(/CREATE TABLE IF NOT EXISTS (\w+)/);
  if (!nameMatch) throw new Error(`Could not parse table name from: ${createStatement.slice(0, 80)}`);
  const bodyMatch = createStatement.match(/\(([\s\S]*)\)\s*$/);
  if (!bodyMatch) throw new Error(`Could not parse column body for table ${nameMatch[1]}`);
  const columns = bodyMatch[1]
    .split(',')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(/\s+/)[0]);
  return { name: nameMatch[1], columns };
}

const tables = SCHEMA_STATEMENTS.map(parseTable);
const SETTINGS_TABLE_EXCEPTION = 'settings';

describe('schema invariants (packages/db/src/schema.ts)', () => {
  it('parsed at least as many tables as schema.ts currently defines', () => {
    // A loose floor, not an exact count — the point is "the parser actually found real tables,"
    // not pinning this test to the exact table count (which would make it a chore to update on
    // every legitimate new table, defeating its own purpose).
    expect(tables.length).toBeGreaterThanOrEqual(30);
  });

  it.each(tables.filter((t) => t.name !== SETTINGS_TABLE_EXCEPTION))(
    '$name has an id, createdAt, updatedAt, and deletedAt column',
    (table) => {
      expect(table.columns, `${table.name} is missing an "id" column`).toContain('id');
      expect(table.columns, `${table.name} is missing a "createdAt" column`).toContain('createdAt');
      expect(table.columns, `${table.name} is missing an "updatedAt" column`).toContain('updatedAt');
      expect(
        table.columns,
        `${table.name} is missing a "deletedAt" column — DataStore.list()/create() filter " +
         "WHERE deletedAt IS NULL for every table unconditionally; without this column, any ` +
          `list('${table.name}')/create('${table.name}', ...) call throws "no such column: deletedAt" ` +
          `(the exact bug bookLocalFiles shipped with — see this file's own header comment).`
      ).toContain('deletedAt');
    }
  );

  it('the settings table is the only one without the standard id/deletedAt shape (by design)', () => {
    const settings = tables.find((t) => t.name === SETTINGS_TABLE_EXCEPTION);
    expect(settings, 'settings table not found — did it get renamed?').toBeDefined();
    expect(settings!.columns).toEqual(['key', 'value', 'updatedAt']);
  });

  it('every migrated column also exists in its CREATE TABLE, so fresh installs get it too', () => {
    for (const [table, column] of COLUMN_MIGRATIONS) {
      expect(tables.find((t) => t.name === table)?.columns, `${table}.${column}`).toContain(column);
    }
  });

  it('every table name is unique', () => {
    const names = tables.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
