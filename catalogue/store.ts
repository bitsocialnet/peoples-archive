// A searchable copy of one list, in SQLite. It is only a cache:
// deleting it costs nothing but the time to read the parts again.
//
// The Mac app runs this on Node's SQLite and the web app on SQLite compiled for
// browsers, so both answer a search in the same way.
//
// Books keep the catalogue's order, most used first, as their row number. The
// word index returns rows in that order, so the first page of a search never
// has to look at, or sort, every match.
import { PART_ROWS, formatNames, fromHex, kindOf, kinds, readManifest, toHex } from './format.ts';
import type { Book, Format, Kind, ListedFile, Manifest, Part } from './format.ts';

export type Value = string | number | Uint8Array;
export type Row = Record<string, unknown>;
export type Statement = { run: (...values: Value[]) => unknown; get: (...values: Value[]) => Row | undefined; all: (...values: Value[]) => Row[] };
export type Database = { exec: (sql: string) => unknown; prepare: (sql: string) => Statement; close: () => void };

export const PAGE = 60;
// How many matches are looked at to find the best ones. The most used come first, so what people
// mean is nearly always among these, and a search for “the” stays as fast as any other.
export const BEST = 300;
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
export type Filters = { text: string; language: string; period: number | ''; author: string; format: Format | ''; kind: Kind | '' };
export type Query = Filters & { order: Order; offset: number };
export const facetNames = ['language', 'period', 'author', 'format', 'kind'] as const;
export type FacetName = (typeof facetNames)[number];
export type Facet = [value: string | number, books: number][];
export const facetLimits: Record<FacetName, number> = { language: 8, period: 5, author: 13, format: formatNames.length, kind: kinds.length };
export type StoredBook = Book & { n: number };
export type Found = { rows: StoredBook[]; total: number };
// `whole` also counts the books that another list already shows.
type Asked = Partial<Query> & { limit?: number; whole?: boolean };
// Case, accents and punctuation don't matter, and neither does what a title begins with.
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const bare = (text: string) => text.replace(/^(?:(?:on|the|a|an) )+/, '');
// 0 for a book with this title or by this author, 1 if the last word is only the start of theirs, 2 if
// the title has these words further on, and 3 if they are somewhere else in its record.
export const RANKS = 4;
export function rankOf(typed: string, { title, author }: Pick<Book, 'title' | 'author'>): number {
  const wanted = bare(plain(typed));
  const words = wanted.split(' ');
  const last = words.pop() ?? '';
  const names = plain(author).split(' ');
  const named = bare(plain(title)) + ' ';
  const isBy = words.every((word) => names.includes(word));
  if (named.startsWith(wanted + ' ') || (isBy && names.includes(last))) return 0;
  if (named.startsWith(wanted) || (isBy && names.some((name) => name.startsWith(last)))) return 1;
  return ` ${named}`.includes(' ' + wanted) ? 2 : 3;
}
const bit = (format: Format) => 1 << formatNames.indexOf(format);

export class Store {
  readonly manifest: Manifest;
  parts: number;
  ready: number;
  private hidden = 0;
  // How many rows of each kind there are, in the order of `kinds`.
  readonly tally: number[];
  private readonly db: Database;
  private readonly withdrawn: Set<string>;
  private readonly statements = new Map<string, Statement>();

  constructor(db: Database, manifest: string) {
    this.manifest = readManifest(manifest);
    this.db = db;
    this.db.exec(`CREATE TABLE IF NOT EXISTS kept (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS part (i INTEGER PRIMARY KEY, sha256 TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS book (n INTEGER PRIMARY KEY, id TEXT NOT NULL, title TEXT NOT NULL,
        author TEXT NOT NULL, volume TEXT NOT NULL, year INTEGER NOT NULL, language TEXT NOT NULL, btih BLOB NOT NULL,
        formats INTEGER NOT NULL, files TEXT NOT NULL, doi TEXT NOT NULL DEFAULT '', kind INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS by_year ON book (year, n);
      CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(line, content='', detail=none, columnsize=0,
        prefix='1 2 3', tokenize='unicode61 remove_diacritics 2');
      CREATE TEMP TABLE hidden (n INTEGER PRIMARY KEY);
      CREATE TEMP TABLE other (id TEXT PRIMARY KEY) WITHOUT ROWID;`);
    // Upgrade older cached SQLite files in place without discarding parts.
    const cols = this.db.prepare('PRAGMA table_info(book)').all();
    if (!cols.some((c) => c.name === 'doi')) {
      this.db.exec("ALTER TABLE book ADD COLUMN doi TEXT NOT NULL DEFAULT '';");
    }
    if (!cols.some((c) => c.name === 'kind')) this.db.exec('ALTER TABLE book ADD COLUMN kind INTEGER NOT NULL DEFAULT 0;');
    this.db.exec("CREATE INDEX IF NOT EXISTS by_doi ON book (doi) WHERE doi != '';");
    this.db.exec('CREATE INDEX IF NOT EXISTS by_kind ON book (kind, n) WHERE kind != 0;');
    this.withdrawn = new Set(this.manifest.withdrawn);
    // The parts already here must be the ones this manifest starts with.
    const known = this.db.prepare('SELECT sha256 FROM part ORDER BY i').all();
    if (known.some((p, i) => p.sha256 !== this.manifest.parts[i]?.sha256)) throw Error('Another catalogue');
    this.parts = known.length;
    this.ready = this.manifest.parts.slice(0, this.parts).reduce((n, p) => n + p.count, 0);
    this.tally = kinds.map((_, i) => (i ? this.count('SELECT count(*) AS n FROM book WHERE kind != 0 AND kind = ?', i) : 0));
    this.tally[0] = this.count('SELECT count(*) AS n FROM book') - this.size;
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
    const book = this.prepare('INSERT INTO book VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const words = this.prepare('INSERT INTO words (rowid, line) VALUES (?, ?)');
    const added = kinds.map(() => 0);
    this.db.exec('BEGIN');
    try {
      books.forEach((b, i) => {
        if ((b.btih && this.withdrawn.has(b.btih)) || this.withdrawn.has(b.id)) return;
        const n = this.parts * PART_ROWS + i + 1;
        const formats = b.formats.reduce((all, format) => all | bit(format), 0);
        const kind = kinds.indexOf(kindOf(b));
        added[kind]++;
        book.run(
          n,
          b.id,
          b.title,
          b.author,
          b.volume,
          b.year,
          b.language,
          b.btih ? fromHex(b.btih) : new Uint8Array(0),
          formats,
          b.files ? JSON.stringify(b.files) : '',
          b.doi ?? '',
          kind,
        );
        words.run(n, `${b.title} ${b.author} ${b.volume} ${b.year || ''} ${b.doi ?? ''}`);
      });
      this.prepare('INSERT INTO part VALUES (?, ?)').run(this.parts, part.sha256);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    added.forEach((n, i) => (this.tally[i] += n));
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
  rows(after: number): StoredBook[] {
    return this.prepare('SELECT * FROM book WHERE n > ? ORDER BY n LIMIT 5000')
      .all(after)
      .map((row) => this.row(row));
  }
  private row({ formats, files, doi, kind, ...row }: Row): StoredBook {
    const rawBtih = row.btih as Uint8Array;
    return {
      ...(row as StoredBook),
      btih: rawBtih.length ? toHex(rawBtih) : '',
      formats: formatNames.filter((name) => Number(formats) & bit(name)),
      ...(files ? { files: JSON.parse(String(files)) as ListedFile[] } : {}),
      ...(doi ? { doi: String(doi) } : {}),
      ...(kind ? { kind: kinds[Number(kind)] as Exclude<Kind, 'book'> } : {}),
    };
  }

  // What another list needs to know to find the books that are in both.
  *ids(): Generator<string> {
    let last = 0;
    for (;;) {
      const rows = this.prepare('SELECT n, id FROM book WHERE n > ? ORDER BY n LIMIT 20000').all(last);
      if (!rows.length) return;
      for (const row of rows) yield String(row.id);
      last = Number(rows[rows.length - 1].n);
    }
  }
  // The rows after `since` whose book is one of these.
  matches(ids: Iterable<string>, since = 0): { n: number; id: string }[] {
    this.db.exec('BEGIN; DELETE FROM other;');
    const insert = this.prepare('INSERT OR IGNORE INTO other VALUES (?)');
    for (const id of ids) insert.run(id);
    this.db.exec('COMMIT');
    const rows = this.prepare('SELECT b.n, b.id FROM book b CROSS JOIN other o ON o.id = b.id WHERE b.n > ?').all(since);
    this.db.exec('DELETE FROM other');
    return rows.map(({ n, id }) => ({ n: Number(n), id: String(id) }));
  }
  // Books that a list before this one already shows.
  hide(rows: Iterable<number>): void {
    this.db.exec('BEGIN; DELETE FROM hidden;');
    const insert = this.prepare('INSERT OR IGNORE INTO hidden VALUES (?)');
    for (const n of rows) insert.run(n);
    this.db.exec('COMMIT');
    this.hidden = this.count('SELECT count(*) AS n FROM hidden');
  }
  get size(): number {
    return this.tally.reduce((sum, n) => sum + n, 0);
  }

  // Every word must match; the last may be unfinished. A pasted DOI URL strips its prefix.
  private where({ text = '', language = '', period = '', author = '', format = '', kind = '', whole = false }: Partial<Filters> & { whole?: boolean }, skip?: FacetName) {
    const cleaned = text
      .trim()
      .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
      .replace(/^doi:\s*/i, '');
    const terms =
      cleaned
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
    if (format && skip !== 'format') conditions.push({ sql: `b.formats & ${bit(format)}`, values: [] });
    if (kind && skip !== 'kind') {
      const number = kinds.indexOf(kind);
      // Most lists have one kind only, and then nothing has to look at each row.
      const isAll = this.tally.every((n, i) => !n || i === number);
      if (!this.tally[number]) conditions.push({ sql: '0', values: [] });
      // The index leaves books out, and SQLite only uses it when the question does too.
      else if (!isAll) conditions.push({ sql: `${number ? 'b.kind != 0 AND ' : ''}b.kind = ${number}`, values: [] });
    }
    const narrowed = conditions.length > (match ? 1 : 0);
    const hiding = this.hidden > 0 && !whole;
    if (hiding) conditions.push({ sql: `${match ? 'w.rowid' : 'b.n'} NOT IN (SELECT n FROM hidden)`, values: [] });
    const from = match ? 'words w CROSS JOIN book b ON b.n = w.rowid' : 'book b';
    return {
      match,
      narrowed,
      hiding,
      sql: 'FROM ' + from + (conditions.length ? ' WHERE ' + conditions.map((c) => c.sql).join(' AND ') : ''),
      values: conditions.flatMap((c) => c.values),
    };
  }

  search({ order = 'used', offset = 0, limit = PAGE, ...query }: Asked): Found {
    const { match, narrowed, hiding, sql, values } = this.where(query);
    const by = match && order === 'used' ? 'w.rowid' : orders[order];
    const rows = this.prepare(`SELECT b.* ${sql} ORDER BY ${by} LIMIT ? OFFSET ?`)
      .all(...values, limit, offset)
      .map((row) => this.row(row));
    // Counting matches in the word index alone is much faster than visiting the books.
    const total = narrowed
      ? this.count(`SELECT count(*) AS n ${sql}`, ...values)
      : match
        ? this.count('SELECT count(*) AS n FROM words WHERE words MATCH ?' + (hiding ? ' AND rowid NOT IN (SELECT n FROM hidden)' : ''), match)
        : this.size - (hiding ? this.hidden : 0);
    return { rows, total };
  }

  // The first matches of what was typed, as row numbers, with how well each one fits. None if nothing was.
  best(query: Asked): { n: number; rank: number }[] {
    const { match, sql, values } = this.where(query);
    if (!match) return [];
    return this.prepare(`SELECT b.n, b.title, b.author ${sql} ORDER BY w.rowid LIMIT ?`)
      .all(...values, BEST)
      .map(({ n, title, author }) => ({ n: Number(n), rank: rankOf(query.text ?? '', { title: String(title), author: String(author) }) }));
  }

  // How many books each language, period, author or format would leave. A group
  // ignores its own choice, so another value can be picked directly. `values`
  // asks for these ones alone, however few books they have.
  facet(name: FacetName, query: Partial<Filters> & { whole?: boolean }, values?: readonly (string | number)[]): Facet {
    const own = kinds.filter((_, i) => this.tally[i]);
    if (name === 'kind' && own.length < 2) return own.map((kind): Facet[number] => [kind, this.search({ ...query, kind: '', limit: 0 }).total]).filter(([, n]) => n > 0);
    const { match, narrowed, hiding, sql, values: asked } = this.where(query, name);
    // Over the whole list this takes a moment, so the answer is kept.
    if (match || narrowed || !this.complete || values) return this.groups(name, sql, asked, values);
    const kept = this.prepare('SELECT value FROM kept WHERE name = ?').get(name);
    const result = kept ? (JSON.parse(String(kept.value)) as Facet) : this.groups(name, 'FROM book b', []);
    if (!kept) this.prepare('INSERT INTO kept VALUES (?, ?)').run(name, JSON.stringify(result));
    if (!hiding) return result;
    const less = new Map(this.groups(name, 'FROM hidden h CROSS JOIN book b ON b.n = h.n', [], name === 'format' ? undefined : result.map(([value]) => value)));
    return result.map(([value, n]): Facet[number] => [value, n - (less.get(value) ?? 0)]).filter(([, n]) => n > 0);
  }
  private groups(name: FacetName, sql: string, asked: readonly Value[], only?: readonly (string | number)[]): Facet {
    if (name === 'format') {
      const sums = this.prepare(`SELECT ${formatNames.map((f) => `sum((b.formats & ${bit(f)}) > 0) AS ${f}`).join(', ')} ${sql}`).get(...asked) ?? {};
      return formatNames.map((f): Facet[number] => [f, Number(sums[f])]).filter(([value, n]) => n > 0 && (!only || only.includes(value)));
    }
    const columns = {
      language: 'b.language',
      period: `CASE WHEN b.year = 0 THEN '' ${periods.map(([, to], i) => `WHEN b.year <= ${to} THEN ${i}`).join(' ')} END`,
      author: 'b.author',
      kind: `CASE b.kind ${kinds.map((kind, i) => `WHEN ${i} THEN '${kind}'`).join(' ')} END`,
    };
    const column = columns[name];
    const picked = only ? `${sql.includes(' WHERE ') ? ' AND' : ' WHERE'} ${column} IN (${only.map(() => '?').join(', ')})` : '';
    const result = this.prepare(`SELECT ${column} AS value, count(*) AS n ${sql}${picked} GROUP BY 1 ORDER BY 2 DESC LIMIT ${only ? only.length : facetLimits[name]}`)
      .all(...asked, ...(only ?? []))
      .map((r): Facet[number] => [r.value as string | number, Number(r.n)])
      .filter(([value]) => value !== '');
    return name === 'period' ? result.sort((x, y) => Number(x[0]) - Number(y[0])) : result;
  }

  close(): void {
    this.db.close();
  }
}
