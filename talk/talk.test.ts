import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Asking, Community, Step } from '../indexers/network.ts';
import type { Draft } from '../src/bridge.ts';
import { bookAt, linkOf, subjectOf } from './about.ts';
import { keyFile, newPrivateKey, publicKeyOf, readKeyFile } from './key.ts';
import { messagesIn, sourceIn, topicsIn } from './messages.ts';
import type { Comment } from './messages.ts';
import { Talk } from './talk.ts';

const btih = 'ab'.repeat(20);
const page = 'https://archive.org/details/mobydick00melv';

test('a book has one address, and every way to write it leads back to the book', () => {
  for (const id of ['mobydick00melv', 'a.b-c_d', btih, btih + '.12']) assert.equal(bookAt(linkOf(id)), id);
  assert.equal(bookAt('http://www.archive.org/details/mobydick00melv/page/n5?view=theater'), 'mobydick00melv');
  for (const other of [
    'https://archive.org/details/',
    'https://archive.org/details/a..b',
    'https://archive.org.example/details/a',
    'https://archive.org/details/' + btih,
    `magnet:?xt=urn:btih:${btih}&tr=wss://x`,
    'mobydick00melv',
    7,
  ])
    // prettier-ignore
    assert.equal(bookAt(other), undefined, String(other));
});

test('a post is about the book that it links to, or the only one in its text', () => {
  assert.equal(subjectOf({ link: page, content: 'Better than https://archive.org/details/emma00aust' }), 'mobydick00melv');
  assert.equal(subjectOf({ link: 'https://example.com/a.jpg', content: page }), undefined);
  assert.equal(subjectOf({ content: `Have you read ${page}?` }), 'mobydick00melv');
  assert.equal(subjectOf({ content: `Good.\n\n${linkOf(btih + '.2')}` }), btih + '.2');
  assert.equal(subjectOf({ content: `${page} and https://archive.org/details/emma00aust` }), undefined);
  assert.equal(subjectOf({ content: `${page} and https://example.com` }), undefined);
  assert.equal(subjectOf({ title: 'Moby Dick', content: 'By Melville, 1851' }), undefined);
});

const comment = (cid: string, more: Partial<Comment> = {}): Comment => ({
  cid,
  content: 'Text of ' + cid,
  timestamp: 1000,
  author: { publicKey: 'key-' + cid, displayName: 'Ada' },
  ...more,
});
test('messages come with their replies, without what was taken down', () => {
  const post = comment('post', {
    title: 'Moby Dick',
    link: page,
    replies: {
      pages: {
        best: {
          comments: [
            comment('second', { timestamp: 1300, content: 'Also https://archive.org/details/emma00aust' }),
            comment('first', { timestamp: 1100, replies: { pages: { best: { comments: [comment('under', { timestamp: 1200, parentCid: 'first' })] } } } }),
            comment('gone', { removed: true, replies: { pages: { best: { comments: [comment('below', { parentCid: 'gone' })] } } } }),
            comment('later', { timestamp: 9e9 }),
          ],
        },
      },
    },
  });
  const found = messagesIn(post, 'home', 2000);
  // A reply stays when the message above it is gone.
  assert.deepEqual(found.map((m) => [m.cid, m.thread, m.parent, m.about]), [
    ['post', 'post', undefined, ['mobydick00melv']],
    ['below', 'post', 'gone', ['mobydick00melv']],
    ['first', 'post', undefined, ['mobydick00melv']],
    ['under', 'post', 'first', ['mobydick00melv']],
    ['second', 'post', undefined, ['mobydick00melv', 'emma00aust']],
  ]); // prettier-ignore
  assert.deepEqual(messagesIn(comment('post', { link: page, deleted: true }), 'home', 2000), []);
  assert.deepEqual(messagesIn(comment('post', { link: 'https://example.com' }), 'home', 2000), []);
  const [listed] = messagesIn(comment('post', { content: `Rare.\u202E\n\n${linkOf(btih)}` }), 'home', 2000);
  assert.deepEqual([listed.about, listed.text], [[btih], 'Rare.']);
});

test('a key survives its file, and other files have none', async () => {
  const privateKey = newPrivateKey();
  const me = { name: 'Ada L.', key: await publicKeyOf(privateKey), privateKey };
  assert.match(me.key, /^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/);
  const { name, text } = keyFile(me);
  assert.equal(name, 'Ada L. key.txt');
  assert.equal(keyFile({ ...me, name: '../..' }).name, '.. .. key.txt');
  assert.deepEqual(readKeyFile(text.replaceAll('\n', '\r\n')), { name: 'Ada L.', privateKey });
  assert.equal(readKeyFile(`Key: ${privateKey.slice(4)}\n`), undefined);
  assert.equal(readKeyFile('Name: Key: ' + privateKey), undefined);
});

const now = Math.floor(Date.now() / 1000);
const community = (messages: Community['messages'] = []): Community => ({ key: 'home', title: 'Home', posts: [], complete: true, fit: { kind: 'made', why: '', notes: [], rules: ['Be kind'] }, messages, writing: ['A note'] }); // prettier-ignore
function reader(steps: Step[], saved?: string) {
  const calls: unknown[][] = [];
  let kept = saved ?? '';
  const next = async () => steps.shift() ?? Promise.reject(Error('timeout'));
  const network = {
    community: async () => community(),
    standing: async () => 'removed',
    say: async (...post: unknown[]) => (calls.push(['say', ...post]), next()),
    takeBack: async (...post: unknown[]) => (calls.push(['takeBack', ...post]), next()),
    vote: async (...post: unknown[]) => (calls.push(['vote', ...post]), next()),
    answer: async (answers: string[]) => (calls.push(['answer', answers]), next()),
    giveUp: async () => void calls.push(['giveUp']),
  } as unknown as Asking;
  const talk = new Talk({
    listed: () => [],
    me: () => ({ name: 'Ada', key: 'ada-key', privateKey: 'secret' }),
    use: (work) => work(network),
    save: (text) => void (kept = text),
    changed: () => {},
  });
  talk.load(saved);
  return { talk, calls, kept: () => kept };
}
const draft: Draft = { community: 'home', about: 'mobydick00melv', title: 'Moby Dick (Herman Melville, 1851)', text: ' Call me. ' };
const posted = { cid: 'mine', author: 'ada-key', timestamp: now, waiting: false };

test('a message goes out after the community’s question, and shows at once', async () => {
  const { talk, calls, kept } = reader([{ asked: [{ type: 'url/iframe', text: 'https://x.example/{userAddress}' }] }, posted]);
  assert.equal(talk.join('home'), false);
  talk.hear(community());
  assert.equal(talk.join('home'), true);
  assert.deepEqual(await talk.say(draft), { asked: [{ type: 'url/iframe', text: 'https://x.example/ada-key' }] });
  assert.deepEqual(await talk.say(draft), { reason: 'busy' });
  assert.deepEqual(await talk.answer(['']), posted);
  assert.deepEqual(calls, [
    ['say', 'home', { title: draft.title, text: 'Call me.', link: page }, { name: 'Ada', key: 'ada-key', privateKey: 'secret' }],
    ['answer', ['']],
  ]);
  const { rooms, talk: messages } = talk.view();
  assert.deepEqual([rooms[0].title, rooms[0].notes, rooms[0].rules], ['Home', ['A note'], ['Be kind']]);
  assert.deepEqual(messages.map((m) => [m.cid, m.mine, m.waiting, m.about, m.text]), [['mine', true, 'community', ['mobydick00melv'], 'Call me.']]); // prettier-ignore
  assert.doesNotMatch(kept(), /secret/);
  // Once the community has it, its own copy counts.
  const { mine: _, waiting: __, ...published } = messages[0];
  talk.hear(community([published]));
  assert.deepEqual([talk.view().talk[0].mine, talk.view().talk[0].waiting], [true, undefined]);
  assert.equal(reader([], kept()).talk.view().talk.length, 1);
});

test('a reply names what it answers, and a book without a page is named in the text', async () => {
  const { talk, calls } = reader([posted, { ...posted, cid: 'other' }]);
  talk.hear(community([{ cid: 'reply', thread: 'post', community: 'home', about: [btih], author: 'b', alias: '', title: 'T', text: 'Hi', timestamp: 5 }]));
  talk.join('home');
  await talk.say({ ...draft, about: btih, parent: 'reply' });
  await talk.say({ ...draft, about: btih });
  assert.deepEqual(calls.map((c) => c[2]), [{ text: 'Call me.', parent: 'reply', thread: 'post' }, { title: draft.title, text: `Call me.\n\n${linkOf(btih)}` }]); // prettier-ignore
  assert.deepEqual(talk.view().talk.find((m) => m.cid === 'mine')?.parent, 'reply');
});

test('nothing is kept when a message is refused, given up or lost', async () => {
  const { talk, calls } = reader([{ refused: 'No links' }, { asked: [{ type: 'text/plain', text: 'Who?' }] }]);
  talk.hear(community());
  talk.join('home');
  assert.deepEqual(await talk.say(draft), { refused: 'No links' });
  await talk.say(draft);
  talk.giveUp();
  assert.deepEqual(await talk.answer(['x']), { reason: 'stopped' });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(calls.at(-1), ['giveUp']);
  assert.deepEqual(await talk.say(draft), { reason: 'timeout' });
  for (const wrong of [
    { ...draft, community: 'elsewhere' },
    { ...draft, about: 'gutenberg:1' },
    { ...draft, text: '  ' },
    { ...draft, parent: 'unknown' },
  ])
    assert.deepEqual(await talk.say(wrong), { reason: 'format' });
  assert.deepEqual(talk.view().talk, []);
});

test('messages can be taken back, and those that a moderator removed go away', async () => {
  const { talk } = reader([posted, { ...posted, cid: 'old', timestamp: now - 3600 }, posted]);
  talk.hear(community());
  talk.join('home');
  await talk.say(draft);
  await talk.say(draft);
  assert.equal(talk.view().talk.length, 2);
  talk.hear(community());
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(
    talk.view().talk.map((m) => m.cid),
    ['mine'],
  );
  await talk.takeBack('mine');
  assert.deepEqual(talk.view().talk, []);
  assert.equal(talk.leave('home'), true);
  assert.deepEqual(talk.view(), { rooms: [], talk: [], topics: [] });
});

test('people can write about a source, whose own post is not shown as it is', async () => {
  const reply = comment('r1', { timestamp: 1100, content: 'The third map is a duplicate.' });
  const post = comment('s1', { title: 'Maps: 3 files', content: '{"schema":"peoples-archive/index/2"}', replies: { pages: { new: { comments: [reply] } } } });
  const thread = sourceIn(post, 'home', { name: 'Maps', about: 'Drawn by hand' }, 2000);
  assert.deepEqual(thread.map((m) => [m.cid, m.title, m.text, m.source]), [['s1', 'Maps', 'Drawn by hand', true], ['r1', 'Maps', 'The third map is a duplicate.', true]]); // prettier-ignore
  const { talk, calls } = reader([{ ...posted, cid: 'answer' }]);
  talk.hear({ ...community(), topics: thread });
  talk.join('home');
  assert.ok('cid' in (await talk.say({ community: 'home', title: '', text: 'So is the first.', parent: 's1' })));
  assert.deepEqual(calls[0][2], { text: 'So is the first.', parent: 's1', thread: 's1' });
});

test('a vote counts before the community has counted it, and can be taken back', async () => {
  const done = { ...posted, cid: 's1' };
  const { talk, calls, kept } = reader([done, { refused: 'No' }, done]);
  assert.deepEqual(talk.votesFor('s1', 4), { voted: false, votes: 4 });
  await talk.vote('home', 's1', true, 4);
  assert.deepEqual(calls[0].slice(0, 4), ['vote', 'home', 's1', true]);
  assert.deepEqual(talk.votesFor('s1', 4), { voted: true, votes: 5 });
  // By now the community has counted it, and other people’s.
  assert.deepEqual(talk.votesFor('s1', 9), { voted: true, votes: 9 });
  assert.deepEqual(talk.votesFor('s1', 4, now + 3600), { voted: true, votes: 4 });
  await talk.vote('home', 's1', false, 5);
  assert.deepEqual(talk.votesFor('s1', 5).voted, true, 'it was refused');
  await talk.vote('home', 's1', false, 5);
  assert.deepEqual(talk.votesFor('s1', 5), { voted: false, votes: 4 });
  assert.deepEqual(reader([], kept()).talk.votesFor('s1', 4), { voted: false, votes: 4 });
});

test('general forum topics support flairs, links, replies, and take-back without touching file-linked talk', async () => {
  const post = comment('t1', {
    title: 'Seeding endangered science books',
    content: 'Who has 500 GB free for the 2024 backup?',
    flairs: [{ text: 'Seeding' }],
    link: 'https://example.org/manifest',
    replies: {
      pages: {
        new: {
          comments: [comment('r1', { timestamp: 1100, content: 'Count me in.' })],
        },
      },
    },
  });
  const parsed = topicsIn(post, 'home', 2000);
  assert.deepEqual(
    parsed.map((m) => [m.cid, m.thread, m.about, m.flair, m.link]),
    [
      ['t1', 't1', [], 'Seeding', 'https://example.org/manifest'],
      ['r1', 't1', [], undefined, undefined],
    ],
  );
  // General post does not appear in file-linked messagesIn.
  assert.deepEqual(messagesIn(post, 'home', 2000), []);

  const { talk, calls } = reader([
    { cid: 'gen1', author: 'ada-key', timestamp: now, waiting: false },
    { cid: 'gen2', author: 'ada-key', timestamp: now + 1, waiting: false },
    { cid: 'gen1', author: 'ada-key', timestamp: now, waiting: false },
  ]);
  talk.hear({ ...community(), description: 'Archive discussions', flairs: ['Seeding', 'Request'] });
  talk.join('home');
  assert.deepEqual(await talk.say({ community: 'home', title: 'Help seed physics', text: 'Let us coordinate here.', flair: 'Seeding' }), {
    cid: 'gen1',
    author: 'ada-key',
    timestamp: now,
    waiting: false,
  });
  assert.equal(talk.view().talk.length, 0);
  assert.equal(talk.view().topics.length, 1);
  assert.equal(talk.view().topics[0].flair, 'Seeding');
  assert.equal(talk.view().rooms[0].description, 'Archive discussions');
  assert.deepEqual(talk.view().rooms[0].flairs, ['Seeding', 'Request']);

  // Reply to the general topic without specifying `about`.
  await talk.say({ community: 'home', title: '', text: 'I can pin 200 GB.', parent: 'gen1' });
  assert.equal(talk.view().topics.length, 2);
  assert.equal(talk.view().topics[1].thread, 'gen1');
  assert.deepEqual(calls[0][2], { title: 'Help seed physics', text: 'Let us coordinate here.', flairs: [{ text: 'Seeding' }] });
  assert.deepEqual(calls[1][2], { text: 'I can pin 200 GB.', parent: 'gen1', thread: 'gen1' });

  // General topic requires a title and rejects unsafe links.
  assert.deepEqual(await talk.say({ community: 'home', title: '  ', text: 'No title' }), { reason: 'format' });
  assert.deepEqual(await talk.say({ community: 'home', title: 'Bad link', text: 'Body', link: 'javascript:alert(1)' }), { reason: 'format' });

  await talk.takeBack('gen1');
  assert.deepEqual(
    talk.view().topics.map((m) => m.cid),
    ['gen2'],
  );
});
