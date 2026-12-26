import { readFileSync } from 'node:fs';
import { discover } from '../src/bitsocial.mjs';

// A temporary acquisition node knows the directory and the edition it wants.
// A custodian needs both the signed catalogue and the book before the loss.
const { rpc, directory, pg, sha256 } = JSON.parse(readFileSync(0, 'utf8'));
const { indexes } = await discover({ rpc, directory }, { timeout: 8000 });
for (const index of indexes) {
  const book = index.books.find((b) => b.pg === pg && b.sha256 === sha256);
  if (book) {
    process.stdout.write(JSON.stringify({ post: index.record.post, author: index.author, book }));
    break;
  }
}
