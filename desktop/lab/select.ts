// A temporary acquisition node knows the directory and the edition it wants.
// A custodian needs both the signed catalogue and the book before the loss.
import { input } from '../../protocol/publish.ts';
import { discover } from '../src/bitsocial.ts';

const { rpc, directory, pg, sha256 } = input<{ rpc: string; directory: string; pg: number; sha256: string }>();
const { indexes } = await discover({ rpc, directory }, { timeout: 8000 });
for (const index of indexes) {
  const book = index.books.find((b) => b.pg === pg && b.sha256 === sha256);
  if (book) {
    process.stdout.write(JSON.stringify({ post: index.record.post, author: index.author, book }));
    break;
  }
}
