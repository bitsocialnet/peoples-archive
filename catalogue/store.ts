// A searchable copy of one large catalogue, in SQLite. It is only a cache:
// deleting it costs nothing but the time to read the parts again.
//
// The Mac app runs this on Node's SQLite and the web app on SQLite compiled for
// browsers, so both answer a search in the same way.
//
// Books keep the catalogue's order, most used first, as their row number. The
// word index returns rows in that order, so the first page of a search never
// has to look at, or sort, every match.
import { PART_ROWS, fromHex, readManifest, toHex } from './format.ts';
import type { Book, Manifest, Part } from './format.ts';

export type Value = string | number | Uint8Array;
export type Row = Record<string, unknown>;
export type Statement = { run: (...values: Value[]) => unknown; get: (...values: Value[]) => Row | undefined; all: (...values: Value[]) => Row[] };
export type Database = { exec: (sql: string) => unknown; prepare: (sql: string) => Statement; close: () => void };

const PAGE = 60;
const periods: readonly (readonly [number, number])[] = [
  [1450, 1799],
  [1800, 1849],
  [1850, 1899],
  [1900, 9999],
];
const orders = {
  used: 'b.n',
  new: 'b.year DESC, b.n',
  old: 'b.year, b.n',
  title: 'b.title COLLATE NOCASE, b.n',
  author: 'b.author COLLATE NOCASE, b.year, b.n',
};
export type Order = keyof typeof orders;
export const isOrder = (v: unknown): v is Order => typeof v === 'string' && Object.hasOwn(orders, v);

// `text` is what someone typed. An empty value leaves a filter out.
export type Filters = { text: string; language: string; period: number | ''; author: string };
export type Query = Filters & { order: Order; offset: number };
export const facetNames = ['language', 'period', 'author'] as const;
export type FacetName = (typeof facetNames)[number];
export type Facet = [value: string | number, books: number][];
export type StoredBook = Book & { n: number };
export type Found = { rows: StoredBook[]; total: number };

export class Store {
  readonly manifest: Manifest;
  parts: number;
  ready: number;
  private readonly db: Database;
  private readonly withdrawn: Set<string>;
  private readonly statements = new Map<string, Statement>();

  constructor(db: Database, manifest: string) {
    this.manifest = readManifest(manifest);
    this.db = db;
    this.db.exec(`CREATE TABLE IF NOT EXISTS kept (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS part (i INTEGER PRIMARY KEY, sha256 TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS book (n INTEGER PRIMARY KEY, id TEXT NOT NULL, title TEXT NOT NULL,
        author TEXT NOT NULL, volume TEXT NOT NULL, year INTEGER NOT NULL, language TEXT NOT NULL, btih BLOB NOT NULL);
      CREATE INDEX IF NOT EXISTS by_year ON book (year, n);
      CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(line, content='', detail=none, columnsize=0,
        prefix='1 2 3', tokenize='unicode61 remove_diacritics 2');`);
    this.withdrawn = new Set(this.manifest.withdrawn);
    // The parts already here must be the ones this manifest starts with.
    const known = this.db.prepare('SELECT sha256 FROM part ORDER BY i').all();
    if (known.some((p, i) => p.sha256 !== this.manifest.parts[i]?.sha256)) throw Error('Another catalogue');
    this.parts = known.length;
    this.ready = this.manifest.parts.slice(0, this.parts).reduce((n, p) => n + p.count, 0);
  }

  get complete(): boolean {
    return this.parts === this.manifest.parts.length;
  }
  get next(): Part | undefined {
    return this.manifest.parts[this.parts];
  }

  // Add the books of the next part, once its bytes have been checked.
  insert(books: readonly Book[]): void {
    const part = this.next;
    if (!part || books.length !== part.count) throw Error('Part integrity');
    const book = this.prepare('INSERT INTO book VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const words = this.prepare('INSERT INTO words (rowid, line) VALUES (?, ?)');
    this.db.exec('BEGIN');
    try {
      books.forEach((b, i) => {
        if (this.withdrawn.has(b.btih)) return;
        const n = this.parts * PART_ROWS + i + 1;
        book.run(n, b.id, b.title, b.author, b.volume, b.year, b.language, fromHex(b.btih));
        words.run(n, `${b.title} ${b.author} ${b.volume} ${b.year}`);
      });
      this.prepare('INSERT INTO part VALUES (?, ?)').run(this.parts, part.sha256);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    this.parts++;
    this.ready += part.count;
  }

  private prepare(sql: string): Statement {
    let statement = this.statements.get(sql);
    if (!statement) this.statements.set(sql, (statement = this.db.prepare(sql)));
    return statement;
  }
  private count(sql: string, ...values: Value[]): number {
    return Number(this.prepare(sql).get(...values)?.n);
  }

  get(n: number): StoredBook | undefined {
    const row = this.prepare('SELECT * FROM book WHERE n = ?').get(n);
    return row && this.row(row);
  }
  private row(row: Row): StoredBook {
    return { ...(row as StoredBook), btih: toHex(row.btih as Uint8Array) };
  }

  // Every word must match; the last may be unfinished.
  private where({ text = '', language = '', period = '', author = '' }: Partial<Filters>, skip?: FacetName) {
    const terms =
      text
        .normalize('NFC')
        .toLowerCase()
        .match(/[\p{L}\p{N}\p{M}\p{Co}]+/gu)
        ?.slice(0, 12) ?? [];
    const match = terms.map((t, i) => `"${t}"${i === terms.length - 1 ? '*' : ''}`).join(' ');
    const between = period === '' ? undefined : periods[period];
    const conditions: { sql: string; values: Value[] }[] = [];
    if (match) conditions.push({ sql: 'words MATCH ?', values: [match] });
    if (language && skip !== 'language') conditions.push({ sql: 'b.language = ?', values: [language] });
    if (between && skip !== 'period') conditions.push({ sql: 'b.year BETWEEN ? AND ?', values: [...between] });
    if (author && skip !== 'author') conditions.push({ sql: 'b.author = ?', values: [author] });
    const from = match ? 'words w CROSS JOIN book b ON b.n = w.rowid' : 'book b';
    return {
      match,
      narrowed: conditions.length > (match ? 1 : 0),
      sql: 'FROM ' + from + (conditions.length ? ' WHERE ' + conditions.map((c) => c.sql).join(' AND ') : ''),
      values: conditions.flatMap((c) => c.values),
    };
  }

  search({ order = 'used', offset = 0, ...query }: Partial<Query>): Found {
    const { match, narrowed, sql, values } = this.where(query);
    const by = match && order === 'used' ? 'w.rowid' : orders[order];
    const rows = this.prepare(`SELECT b.* ${sql} ORDER BY ${by} LIMIT ${PAGE} OFFSET ?`)
      .all(...values, offset)
      .map((row) => this.row(row));
    // Counting matches in the word index alone is much faster than visiting the books.
    const total = narrowed
      ? this.count(`SELECT count(*) AS n ${sql}`, ...values)
      : match
        ? this.count('SELECT count(*) AS n FROM words WHERE words MATCH ?', match)
        : this.count('SELECT count(*) AS n FROM book');
    return { rows, total };
  }

  // How many books each language, period or author would leave. A group ignores
  // its own choice, so another value can be picked directly.
  facet(name: FacetName, query: Partial<Filters>): Facet {
    const columns: Record<FacetName, [string, number]> = {
      language: ['b.language', 8],
      period: [`CASE ${periods.map(([, to], i) => `WHEN b.year <= ${to} THEN ${i}`).join(' ')} END`, periods.length],
      author: ['b.author', 13],
    };
    const [column, limit] = columns[name];
    const { match, narrowed, sql, values } = this.where(query, name);
    // Over the whole catalogue this takes a moment, so the answer is kept.
    const whole = !match && !narrowed && this.complete;
    const kept = whole ? this.prepare('SELECT value FROM kept WHERE name = ?').get(name) : undefined;
    if (kept) return JSON.parse(String(kept.value)) as Facet;
    const result = this.prepare(`SELECT ${column} AS value, count(*) AS n ${sql} GROUP BY 1 ORDER BY 2 DESC LIMIT ${limit}`)
      .all(...values)
      .map((r): Facet[number] => [r.value as string | number, Number(r.n)])
      .filter(([value]) => value !== '');
    if (name === 'period') result.sort((a, b) => Number(a[0]) - Number(b[0]));
    if (whole) this.prepare('INSERT INTO kept VALUES (?, ?)').run(name, JSON.stringify(result));
    return result;
  }

  close(): void {
    this.db.close();
  }
}
