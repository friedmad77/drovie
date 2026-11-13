#!/usr/bin/env node
/**
 * Compares two databases' schema and data, ignoring values that depend on
 * when the rows were written (timestamps) and pgmigrations' run times.
 * Exits 1 and prints the differences when they don't match.
 *
 * Used to prove the migration baseline builds the same database as running
 * every migration in order: see tools/db/check-migration-baseline.sh.
 *
 * Usage: node tools/db/compare-databases.cjs <database-url-a> <database-url-b>
 * Needs the `pg` package (run with NODE_PATH=backend/node_modules).
 */
const { Client } = require('pg');

const SCHEMA_QUERIES = {
  columns: `SELECT table_name || '.' || column_name || ' ' || data_type || ' null=' || is_nullable
              || ' default=' || COALESCE(column_default, '') || ' len=' || COALESCE(character_maximum_length::text, '')
              || ' prec=' || COALESCE(numeric_precision::text, '') || ',' || COALESCE(numeric_scale::text, '') AS d
            FROM information_schema.columns WHERE table_schema = 'public'`,
  constraints: `SELECT c.conrelid::regclass || ' ' || c.conname || ' ' || pg_get_constraintdef(c.oid) AS d
                FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public'`,
  indexes: `SELECT indexdef AS d FROM pg_indexes WHERE schemaname = 'public'`,
  views: `SELECT viewname || ': ' || definition AS d FROM pg_views WHERE schemaname = 'public'`,
  functions: `SELECT pg_get_functiondef(p.oid) AS d FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
                AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`,
  triggers: `SELECT pg_get_triggerdef(t.oid) AS d FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
             JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal`,
  sequences: `SELECT sequencename || ' ' || data_type || ' ' || increment_by || ' ' || COALESCE(last_value::text, 'unused') AS d
              FROM pg_sequences WHERE schemaname = 'public' AND sequencename NOT LIKE 'pgmigrations%'`,
  extensions: `SELECT extname AS d FROM pg_extension`,
  enums: `SELECT t.typname || ': ' || string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) AS d
          FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid GROUP BY t.typname`,
};

// A dump-and-restore rewrites `ARRAY['a'::varchar]::text[]` as
// `ARRAY[('a'::varchar)::text]`: the same expression, spelled differently.
// Compare definitions with casts and parentheses removed.
const normalize = d => d
  .replace(/::(character varying|text)(\[\])?/g, '')
  .replace(/[()\s]/g, '');

async function snapshot(url) {
  const client = new Client({ connectionString: url });
  await client.connect();
  const out = {};
  for (const [name, sql] of Object.entries(SCHEMA_QUERIES)) {
    const rows = (await client.query(sql)).rows.map(r => r.d);
    out[name] = (name === 'columns' ? rows : rows.map(normalize)).sort();
  }
  out.migrations = (await client.query('SELECT name AS d FROM pgmigrations')).rows.map(r => r.d).sort();

  // Data: every row of every table, minus timestamp columns.
  const tables = (await client.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'pgmigrations'`
  )).rows.map(r => r.table_name);
  out.data = [];
  for (const table of tables) {
    const cols = (await client.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1
          AND data_type NOT LIKE 'timestamp%' AND data_type <> 'date'
        ORDER BY ordinal_position`, [table]
    )).rows.map(r => `"${r.column_name}"`);
    if (cols.length === 0) continue;
    const rows = (await client.query(`SELECT ${cols.join(', ')} FROM public."${table}"`)).rows;
    for (const row of rows) out.data.push(`${table} ${JSON.stringify(row)}`);
  }
  out.data.sort();
  await client.end();
  return out;
}

(async () => {
  const [a, b] = process.argv.slice(2);
  if (!a || !b) {
    console.error('usage: compare-databases.cjs <database-url-a> <database-url-b>');
    process.exit(2);
  }
  const [sa, sb] = await Promise.all([snapshot(a), snapshot(b)]);
  let differences = 0;
  for (const key of Object.keys(sa)) {
    const setB = new Set(sb[key]);
    const setA = new Set(sa[key]);
    const onlyA = sa[key].filter(x => !setB.has(x));
    const onlyB = sb[key].filter(x => !setA.has(x));
    if (onlyA.length || onlyB.length) {
      differences += onlyA.length + onlyB.length;
      console.log(`✗ ${key}`);
      onlyA.slice(0, 20).forEach(x => console.log(`  - only in A: ${x.slice(0, 300)}`));
      onlyB.slice(0, 20).forEach(x => console.log(`  + only in B: ${x.slice(0, 300)}`));
    } else {
      console.log(`✓ ${key} (${sa[key].length})`);
    }
  }
  if (differences) {
    console.log(`❌ ${differences} difference(s)`);
    process.exit(1);
  }
  console.log('✅ Databases match');
})().catch(err => {
  console.error(err);
  process.exit(2);
});
