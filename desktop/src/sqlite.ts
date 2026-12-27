// pkc-js expects a native SQLite module. Node has one built in, which spares the
// app a compiled file for every version of Electron. A reader keeps nothing in it.
import { DatabaseSync } from 'node:sqlite';

export default class Database extends DatabaseSync {
  pragma(text: string): unknown[] {
    return this.prepare('PRAGMA ' + text).all();
  }
}
