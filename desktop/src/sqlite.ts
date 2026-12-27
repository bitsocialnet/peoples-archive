// pkc-js expects a native SQLite module. Node has one built in, which spares the
// app a compiled file for every version of Electron. This gives it the names and
// the habits of the other one, as far as pkc-js uses them.
import { DatabaseSync, backup } from 'node:sqlite';
import type { SQLInputValue, StatementSync } from 'node:sqlite';

const names: Record<number, string> = {
  1: 'SQLITE_ERROR',
  5: 'SQLITE_BUSY',
  6: 'SQLITE_LOCKED',
  8: 'SQLITE_READONLY',
  10: 'SQLITE_IOERR',
  11: 'SQLITE_CORRUPT',
  13: 'SQLITE_FULL',
  14: 'SQLITE_CANTOPEN',
  15: 'SQLITE_PROTOCOL',
  19: 'SQLITE_CONSTRAINT',
  26: 'SQLITE_NOTADB',
};
// The last byte of an extended code is the plain one, which is enough to tell them apart.
function named<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    const { errcode } = error as { errcode?: number };
    if (errcode === undefined) throw error;
    throw Object.assign(error as Error, { code: names[errcode & 0xff] ?? 'SQLITE_ERROR' });
  }
}
const isNamed = (v: unknown): v is object => v !== null && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v);
// Older versions of Node refuse a value that is missing, and all of them refuse true and false.
const plain = (v: unknown) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v) as SQLInputValue;
// The values may come one by one, in a list, or by name. Those with names go first.
const values = (given: unknown[]): [Record<string, SQLInputValue>, ...SQLInputValue[]] => [
  Object.fromEntries(given.filter(isNamed).flatMap((v) => Object.entries(v).map(([key, x]) => [key, plain(x)]))),
  ...given
    .filter((v) => !isNamed(v))
    .flat()
    .map(plain),
];
const own = (v: unknown) => (v instanceof Uint8Array ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : v);

class Statement {
  private shape: 'row' | 'raw' | 'pluck' = 'row';
  private readonly statement: StatementSync;
  constructor(statement: StatementSync) {
    this.statement = statement;
    statement.setAllowUnknownNamedParameters(true);
  }
  raw(on = true): this {
    this.shape = on ? 'raw' : 'row';
    this.statement.setReturnArrays(on);
    return this;
  }
  pluck(on = true): this {
    this.raw(on);
    if (on) this.shape = 'pluck';
    return this;
  }
  private row(row: unknown): unknown {
    if (row === undefined) return undefined;
    if (this.shape === 'row') return Object.fromEntries(Object.entries(row as object).map(([key, v]) => [key, own(v)]));
    const cells = (row as unknown[]).map(own);
    return this.shape === 'pluck' ? cells[0] : cells;
  }
  run(...given: unknown[]) {
    return named(() => this.statement.run(...values(given)));
  }
  get(...given: unknown[]): unknown {
    return this.row(named(() => this.statement.get(...values(given))));
  }
  all(...given: unknown[]): unknown[] {
    return named(() => this.statement.all(...values(given))).map((row) => this.row(row));
  }
  *iterate(...given: unknown[]): Generator {
    for (const row of this.statement.iterate(...values(given))) yield this.row(row);
  }
}

type Options = { readonly?: boolean; fileMustExist?: boolean; timeout?: number };
type Progress = { totalPages: number; remainingPages: number };
export default class Database {
  private readonly db: DatabaseSync;
  readonly name: string;
  constructor(path = ':memory:', { readonly = false, fileMustExist = false, timeout = 5000 }: Options = {}) {
    this.name = path;
    // SQLite makes a missing file, unless its address says not to.
    const address = fileMustExist && !readonly ? new URL('file://' + path.split('/').map(encodeURIComponent).join('/') + '?mode=rw') : path;
    this.db = named(() => new DatabaseSync(address, { readOnly: readonly, timeout }));
  }
  get open(): boolean {
    return this.db.isOpen;
  }
  get inTransaction(): boolean {
    return this.db.isTransaction;
  }
  prepare(sql: string): Statement {
    return named(() => new Statement(this.db.prepare(sql)));
  }
  exec(sql: string): this {
    named(() => this.db.exec(sql));
    return this;
  }
  pragma(text: string, { simple = false } = {}): unknown {
    const statement = this.prepare('PRAGMA ' + text);
    return simple ? statement.pluck().get() : statement.all();
  }
  // Inside another transaction, this is a step of it that can be undone alone.
  transaction<A extends unknown[], R>(work: (...args: A) => R) {
    const run =
      (begin: string) =>
      (...args: A): R => {
        const inner = this.inTransaction;
        this.exec(inner ? 'SAVEPOINT step' : begin);
        try {
          const result = work(...args);
          this.exec(inner ? 'RELEASE step' : 'COMMIT');
          return result;
        } catch (error) {
          if (this.inTransaction) this.exec(inner ? 'ROLLBACK TO step; RELEASE step' : 'ROLLBACK');
          throw error;
        }
      };
    return Object.assign(run('BEGIN'), { deferred: run('BEGIN DEFERRED'), immediate: run('BEGIN IMMEDIATE'), exclusive: run('BEGIN EXCLUSIVE') });
  }
  backup(to: string, { progress }: { progress?: (state: Progress) => number } = {}): Promise<unknown> {
    return backup(this.db, to, { ...(progress && { progress: (state: Progress) => void progress(state) }) });
  }
  close(): this {
    if (this.open) this.db.close();
    return this;
  }
}
