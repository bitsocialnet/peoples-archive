// A searchable copy of one large catalogue, in SQLite. It is only a cache:
// deleting the file costs nothing but the time to read the parts again.
//
// Books keep the catalogue's order, most used first, as their row number. The
// word index returns rows in that order, so the first page of a search never
// has to look at, or sort, every match.
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import { PART_ROWS, decodePart, readManifest } from '../../catalogue/format.mjs';

const MAX_PART_TEXT = 32 * 1024 * 1024;
const PAGE = 60;
export const periods = [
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

export class Store {
  constructor(file, manifest) {
    this.manifest = readManifest(manifest);
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -65536;
      CREATE TABLE IF NOT EXISTS kept (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS part (i INTEGER PRIMARY KEY, sha256 TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS book (n INTEGER PRIMARY KEY, id TEXT NOT NULL, title TEXT NOT NULL,
        author TEXT NOT NULL, volume TEXT NOT NULL, year INTEGER NOT NULL, language TEXT NOT NULL, btih BLOB NOT NULL);
      CREATE INDEX IF NOT EXISTS by_year ON book (year, n);
      CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(line, content='', detail=none, columnsize=0,
        prefix='1 2 3', tokenize='unicode61 remove_diacritics 2');`);
    this.withdrawn = new Set(this.manifest.withdrawn);
    this.parts = this.db.prepare('SELECT count(*) AS n FROM part').get().n;
    // The parts already here must be the ones this manifest starts with.
    const known = this.db.prepare('SELECT sha256 FROM part ORDER BY i').all();
    if (known.some((p, i) => p.sha256 !== this.manifest.parts[i]?.sha256)) throw Error('Another catalogue');
    this.statements = new Map();
    this.ready = this.manifest.parts.slice(0, this.parts).reduce((n, p) => n + p.count, 0);
  }

  get complete() {
    return this.parts === this.manifest.parts.length;
  }

  // Add the next part. `data` is the compressed file, from anywhere.
  add(data) {
    const part = this.manifest.parts[this.parts];
    if (data.length !== part.bytes || createHash('sha256').update(data).digest('hex') !== part.sha256)
      throw Error('Part integrity');
    const books = decodePart(
      gunzipSync(data, { maxOutputLength: MAX_PART_TEXT }).toString('utf8'),
      part.count,
    );
    const book = this.prepare('INSERT INTO book VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const words = this.prepare('INSERT INTO words (rowid, line) VALUES (?, ?)');
    this.db.exec('BEGIN');
    try {
      books.forEach((b, i) => {
        if (this.withdrawn.has(b.btih)) return;
        const n = this.parts * PART_ROWS + i + 1;
        book.run(n, b.id, b.title, b.author, b.volume, b.year, b.language, Buffer.from(b.btih, 'hex'));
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

  prepare(sql) {
    if (!this.statements.has(sql)) this.statements.set(sql, this.db.prepare(sql));
    return this.statements.get(sql);
  }

  get(n) {
    const row = this.prepare('SELECT * FROM book WHERE n = ?').get(n);
    return row && this.row(row);
  }
  row({ btih, ...row }) {
    return { ...row, btih: Buffer.from(btih).toString('hex') };
  }

  // `text` is what someone typed. Every word must match; the last may be unfinished.
  where({ text = '', language = '', period = '', author = '' }, skip) {
    const terms =
      text
        .normalize('NFC')
        .toLowerCase()
        .match(/[\p{L}\p{N}\p{M}\p{Co}]+/gu)
        ?.slice(0, 12) ?? [];
    const match = terms.map((t, i) => `"${t}"${i === terms.length - 1 ? '*' : ''}`).join(' ');
    const conditions = Object.entries({
      match: match && ['words MATCH ?', match],
      language: language && ['b.language = ?', language],
      period: periods[period] && ['b.year BETWEEN ? AND ?', ...periods[period]],
      author: author && ['b.author = ?', author],
    }).filter(([key, value]) => value && key !== skip);
    const from = match ? 'words w CROSS JOIN book b ON b.n = w.rowid' : 'book b';
    return {
      match,
      narrowed: conditions.length > (match ? 1 : 0),
      sql:
        'FROM ' +
        from +
        (conditions.length ? ' WHERE ' + conditions.map(([, [sql]]) => sql).join(' AND ') : ''),
      values: conditions.flatMap(([, [, ...values]]) => values),
    };
  }

  search({ order = 'used', offset = 0, ...query }) {
    const { match, narrowed, sql, values } = this.where(query);
    const by = match && order === 'used' ? 'w.rowid' : (orders[order] ?? orders.used);
    const rows = this.prepare(`SELECT b.* ${sql} ORDER BY ${by} LIMIT ${PAGE} OFFSET ?`)
      .all(...values, offset)
      .map((row) => this.row(row));
    // Counting matches in the word index alone is much faster than visiting the books.
    const total = narrowed
      ? this.prepare(`SELECT count(*) AS n ${sql}`).get(...values).n
      : match
        ? this.prepare('SELECT count(*) AS n FROM words WHERE words MATCH ?').get(match).n
        : this.prepare('SELECT count(*) AS n FROM book').get().n;
    return { rows, total };
  }

  // How many books each language, period or author would leave. A group ignores
  // its own choice, so another value can be picked directly.
  facet(name, query) {
    const [column, limit] = {
      language: ['b.language', 8],
      period: [
        `CASE ${periods.map(([, to], i) => `WHEN b.year <= ${to} THEN ${i}`).join(' ')} END`,
        periods.length,
      ],
      author: ['b.author', 13],
    }[name];
    const { match, narrowed, sql, values } = this.where(query, name);
    // Over the whole catalogue this takes a moment, so the answer is kept.
    const whole = !match && !narrowed && this.complete;
    const kept = whole && this.prepare('SELECT value FROM kept WHERE name = ?').get(name);
    if (kept) return JSON.parse(kept.value);
    const result = this.prepare(
      `SELECT ${column} AS value, count(*) AS n ${sql} GROUP BY 1 ORDER BY 2 DESC LIMIT ${limit}`,
    )
      .all(...values)
      .map((r) => [r.value, r.n])
      .filter(([value]) => value !== '');
    if (name === 'period') result.sort((a, b) => a[0] - b[0]);
    if (whole) this.prepare('INSERT INTO kept VALUES (?, ?)').run(name, JSON.stringify(result));
    return result;
  }

  close() {
    this.db.close();
  }
}
