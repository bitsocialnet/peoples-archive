import assert from 'node:assert/strict';
import { test } from 'node:test';
import Database from '../src/sqlite.ts';

test('the built-in SQLite takes and gives what pkc-js expects', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT UNIQUE, flag, data BLOB)');
  const add = db.prepare('INSERT INTO t (name, flag, data) VALUES (@name, @flag, @data)');
  add.run({ name: 'a', flag: true, data: Buffer.from('x'), unused: 1 });
  add.run({ name: 'b', flag: undefined, data: null });
  db.prepare('INSERT INTO t (name, flag) VALUES (?, ?)').run(['c', false]);
  assert.deepEqual(db.prepare('SELECT name, flag FROM t WHERE id > ? ORDER BY id').all(0), [{ name: 'a', flag: 1 }, { name: 'b', flag: null }, { name: 'c', flag: 0 }]); // prettier-ignore
  assert.ok(Buffer.isBuffer(db.prepare('SELECT data FROM t').pluck().get()));
  assert.deepEqual(db.prepare('SELECT id, name FROM t').raw().get(), [1, 'a']);
  assert.deepEqual([...db.prepare('SELECT name FROM t').pluck().iterate()], ['a', 'b', 'c']);
  assert.throws(() => add.run({ name: 'a', flag: 1, data: null }), { code: 'SQLITE_CONSTRAINT' });
  db.pragma('user_version = 4');
  assert.equal(db.pragma('user_version', { simple: true }), 4);
});

test('a step inside a transaction can fail alone', () => {
  const db = new Database();
  db.exec('CREATE TABLE t (n)');
  const add = db.transaction((n: number, fail: boolean) => {
    db.prepare('INSERT INTO t VALUES (?)').run(n);
    if (fail) throw Error('no');
  });
  db.transaction(() => {
    add(1, false);
    assert.throws(() => add(2, true));
  }).immediate();
  assert.throws(() => add(3, true));
  assert.deepEqual(db.prepare('SELECT n FROM t').pluck().all(), [1]);
  assert.equal(db.inTransaction, false);
});
