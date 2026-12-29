import assert from 'node:assert/strict';
import test from 'node:test';
import type { ListInfo } from '../src/bridge.ts';
import { answer, isAgain, noChoices, nothingFound, question, questionKey } from '../src/lib/library.ts';
import type { Library, Scope } from '../src/lib/library.ts';

test('the best matches are looked up again once every book has loaded', () => {
  const scope = (complete: boolean, query: string): Scope => ({
    library: { lists: [] as ListInfo[], catalogue: { ready: complete ? 200 : 100, complete } } as unknown as Library,
    messages: new Map(),
    route: 'browse',
    kind: '',
    filter: '',
    choices: noChoices,
    query,
    sort: 'grouped',
  });
  const pages = (from: Scope) => {
    const { catalogue } = from.library;
    assert.ok(catalogue);
    return answer(
      question(from),
      [],
      catalogue,
      Array.from({ length: 120 }, (_, i) => ({ id: 'b' + i }) as never),
      200,
      nothingFound,
    );
  };
  const searched = pages(scope(false, 'whale'));
  assert.equal(questionKey(scope(false, 'whale'), searched), searched.key);
  const later = questionKey(scope(true, 'whale'), searched);
  assert.notEqual(later, searched.key);
  assert.deepEqual([isAgain(later, searched), isAgain(questionKey(scope(true, 'whales'), searched), searched)], [true, false]);
  // Without a search, books that load later come after the ones that are here.
  const browsed = pages(scope(false, ''));
  assert.equal(questionKey(scope(true, ''), browsed), browsed.key);
});
