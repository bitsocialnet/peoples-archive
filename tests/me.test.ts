import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Answered, Errand } from '../profiles/away.ts';
import { fullUntil } from '../profiles/profile.ts';
import type { About, Profile } from '../profiles/profile.ts';
import { day } from '../src/lib/format.ts';
import { wentWrong } from '../src/lib/went-wrong.ts';
import { openMe } from '../talk/me.ts';
import type { Env, Home } from '../talk/me.ts';
import { accountServer, CODE } from './accounts.ts';

type Asked = { address: string; errand: Errand; about: About };
// One browser. Its tabs share what is saved, but don't hear from each other. `nodes` has the profiles that
// nodes elsewhere keep, by the address of the node.
function browser(nodes = new Map<string, Profile>(), more: Partial<Env> = {}) {
  let disk: string | undefined;
  const files: string[] = [];
  const asked: Asked[] = [];
  const away = (address: string, _: string, errand: Errand, about: About): Promise<Answered> => {
    asked.push({ address, errand, about });
    const node = new URL(address).origin;
    const kept = nodes.get(node);
    if (errand === 'delete') nodes.delete(node);
    if (errand === 'delete' || (errand === 'read' && !kept)) return Promise.resolve('none');
    const page = kept && errand !== 'edit' ? kept : { key: '', notes: [], since: 5, seen: 6, ...kept, ...about };
    nodes.set(node, page);
    return Promise.resolve(page);
  };
  const env = (): Env => ({
    saved: disk,
    change: (next) => Promise.resolve((disk = next(disk))),
    changed: () => {},
    saveAs: (text) => files.push(text) > 0,
    node: () => '',
    away,
    say: () => Promise.resolve('note-1'),
    takeBack: () => Promise.resolve(true),
    ...more,
  });
  return {
    saved: () => (disk ? (JSON.parse(disk) as { name: string; key: string; kept: boolean; privateKey: string }) : null),
    put: (text: string) => void (disk = text),
    files,
    asked,
    away,
    tab: () => openMe(env()),
  };
}
const until = async (isTrue: () => boolean) => {
  for (let i = 0; i < 200 && !isTrue(); i++) await new Promise((resolve) => void setTimeout(resolve, 5));
  assert.ok(isTrue());
};

const node = 'ws://127.0.0.1:9';
let plain: Awaited<ReturnType<typeof accountServer>>;
let strict: Awaited<ReturnType<typeof accountServer>>;
before(async () => {
  plain = await accountServer({ node });
  strict = await accountServer({ byEmail: true });
});
after(() => {
  plain.off();
  strict.off();
});
const password = 'correct horse battery';

test('a name that two tabs change stays with its own key', async () => {
  const { tab, saved } = browser();
  const [first, second] = [tab(), tab()];
  assert.ok(await first.actions.create('Ada'));
  const { key } = first.view().me!;
  // The second one doesn't know about that key, and still doesn't replace it.
  assert.ok(await second.actions.create('Grace'));
  assert.deepEqual(saved()?.key, key);
  assert.deepEqual(second.view().me, { key, name: 'Grace', kept: false, backedUp: false, step: 'file' });
  assert.ok(await first.actions.confirm());
  assert.deepEqual(first.view().me, { key, name: 'Grace', kept: true, backedUp: true });
  assert.equal(await second.actions.create('Emmy'), false);
  assert.ok(await second.actions.edit({ name: 'Emmy', about: '', picture: '' }));
  assert.deepEqual(second.view().me, { key, name: 'Emmy', kept: true, backedUp: true });
});
test('only the key that was saved as a file counts as saved', async () => {
  const { tab, saved } = browser();
  const first = tab();
  await first.actions.create('Ada');
  const second = tab();
  assert.ok(await second.actions.remove());
  await second.actions.create('Grace');
  const { key } = second.view().me!;
  assert.notEqual(first.view().me!.key, key);
  // The first one still shows the old key, so what its reader saved is not this one.
  assert.equal(await first.actions.confirm(), false);
  assert.equal(first.view().me!.key, key);
  assert.equal(first.writer(), undefined);
  assert.equal(saved()?.kept, false);
});
test('a name that was removed in one tab doesn’t come back from another', async () => {
  const { tab, saved } = browser();
  const first = tab();
  await first.actions.create('Ada');
  await first.actions.confirm();
  const [second, third] = [tab(), tab()];
  assert.ok(await first.actions.remove());
  assert.equal(await second.actions.edit({ name: 'Ada L.', about: '', picture: '' }), false);
  assert.equal(second.view().me, null);
  assert.equal(saved(), null);
  assert.ok(await third.actions.remove());
});
test('a name from before there were accounts still works', async () => {
  const { tab, saved, put } = browser();
  await tab().actions.create('Ada');
  const { name, key, privateKey } = saved()!;
  put(JSON.stringify({ name, key, privateKey, kept: true }));
  const now = tab();
  assert.deepEqual(now.view(), { me: { key, name, kept: true, backedUp: true }, earlier: [], service: 'rpc.bitsocialforge.com' });
  assert.equal(now.writer()?.privateKey, privateKey);
});

test('signing up makes an account and a profile, and neither the service nor the screen gets a secret', async () => {
  const nodes = new Map<string, Profile>();
  const { tab, saved, asked } = browser(nodes);
  const ada = tab();
  assert.deepEqual(await ada.actions.signUp({ name: 'Ada', email: ' Ada@Example.com ', password: 'short', host: plain.host }), { problem: 'invalid_password' });
  assert.equal(ada.view().me, null, 'a refused form leaves nothing behind');
  assert.deepEqual(await ada.actions.signUp({ name: 'Ada', email: ' Ada@Example.com ', password, host: plain.host }), { ok: true });
  await until(() => !!ada.view().me?.profile);
  const { me, service } = ada.view();
  assert.deepEqual({ name: me?.name, kept: me?.kept, backedUp: me?.backedUp }, { name: 'Ada', kept: true, backedUp: false });
  assert.deepEqual(me?.account, { email: 'ada@example.com', host: plain.host, settings: `http://${plain.host}/settings` });
  assert.equal(service, plain.host, 'the next log-in starts with the same service');
  const [token] = plain.service.accounts.get('ada@example.com')!.tokens;
  assert.deepEqual([asked[0].address, asked[0].errand, asked[0].about.name], [`${node}/${token}`, 'new', 'Ada']);
  const { privateKey } = saved()!;
  for (const secret of [password, privateKey]) assert.ok(!plain.service.heard.join('\n').includes(secret));
  for (const secret of [password, privateKey, token]) assert.ok(!JSON.stringify(ada.view()).includes(secret));

  // Another device: the same key, with the name from the profile.
  const other = browser(nodes);
  const phone = other.tab();
  assert.deepEqual(await phone.actions.logIn({ email: 'ada@example.com', password: password + '!', host: plain.host }), { problem: 'invalid_login' });
  assert.deepEqual(await phone.actions.logIn({ email: 'ada@example.com', password, host: plain.host }), { ok: true });
  assert.deepEqual([phone.view().me?.key, phone.view().me?.name, phone.view().me?.unnamed], [me?.key, 'Ada', undefined]);
  assert.equal(phone.writer()?.privateKey, privateKey);

  // What changes on one shows on the other once it looks.
  assert.ok(await phone.actions.edit({ name: 'Ada L.', about: 'Old novels', picture: 'https://example.com/ada.png' }));
  assert.ok(await ada.actions.refresh());
  assert.deepEqual([ada.view().me?.name, ada.view().me?.profile?.page.about], ['Ada L.', 'Old novels']);

  // Logging out takes the key along and ends the session there.
  const tokens = plain.service.accounts.get('ada@example.com')!.tokens.size;
  assert.ok(await phone.actions.logOut(false));
  assert.equal(other.saved()?.key, undefined);
  assert.equal(phone.view().me, null);
  assert.equal(plain.service.accounts.get('ada@example.com')!.tokens.size, tokens - 1);
  // Or it stays, without the account.
  assert.ok(await ada.actions.logOut(true));
  assert.deepEqual([ada.view().me?.account, ada.view().me?.profile, ada.writer()?.privateKey], [undefined, undefined, privateKey]);
});
test('a key that is in use only makes way when its owner says so', async () => {
  const nodes = new Map<string, Profile>();
  const first = browser(nodes).tab();
  await first.actions.signUp({ name: 'Grace', email: 'grace@example.com', password, host: plain.host });
  await until(() => !!first.view().me?.profile);
  const { tab, files } = browser(nodes);
  const now = tab();
  await now.actions.create('Emmy');
  await now.actions.confirm();
  const { key } = now.view().me!;
  const login = { email: 'grace@example.com', password, host: plain.host };
  assert.deepEqual(await now.actions.logIn(login), { replaces: true });
  assert.equal(now.view().me?.key, key);
  await now.actions.cancel();
  assert.deepEqual(await now.actions.accept(), { problem: 'key_changed' });
  assert.deepEqual(await now.actions.logIn(login), { replaces: true });
  assert.deepEqual(await now.actions.accept(), { ok: true });
  assert.equal(now.view().me?.name, 'Grace');
  assert.deepEqual(now.view().earlier, [{ key, name: 'Emmy' }]);
  // The earlier key can still be saved, and only then is it worth deleting.
  assert.ok(await now.actions.saveEarlier(key));
  assert.match(files.at(-1)!, new RegExp(`Address: ${key}`));
  assert.ok(await now.actions.dropEarlier(key));
  assert.deepEqual(now.view().earlier, []);
});
test('an account for a key that is there already keeps the key', async () => {
  const { tab } = browser();
  const now = tab();
  await now.actions.create('Mary');
  await now.actions.confirm();
  const { key } = now.view().me!;
  assert.deepEqual(await now.actions.signUp({ name: 'Mary', email: 'mary@example.com', password, host: plain.host }), { ok: true });
  assert.deepEqual([now.view().me?.key, now.view().me?.backedUp], [key, true]);
  // Refused, the key and its name are still there.
  const { tab: another } = browser();
  const second = another();
  await second.actions.create('Jane');
  await second.actions.confirm();
  assert.deepEqual(await second.actions.signUp({ name: 'Jane', email: 'mary@example.com', password, host: plain.host }), { problem: 'email_taken' });
  assert.deepEqual([second.view().me?.name, second.view().me?.kept, second.view().me?.account], ['Jane', true, undefined]);
});
test('a code from the email finishes a sign-up, also after a reload', async () => {
  const { tab } = browser();
  assert.deepEqual(await tab().actions.signUp({ name: 'Ada', email: 'ada@example.com', password, host: strict.host }), { problem: 'email_unverified' });
  const again = tab();
  assert.deepEqual([again.view().me?.step, again.view().me?.account?.email, again.writer()], ['code', 'ada@example.com', undefined]);
  assert.deepEqual(await again.actions.verify({ password, code: '000000' }), { problem: 'invalid_code' });
  assert.deepEqual(await again.actions.verify({ password, code: ` ${CODE} ` }), { ok: true });
  assert.deepEqual([again.view().me?.kept, again.view().me?.step], [true, undefined]);
  // This service runs no profiles, which the reader is told, and can still write.
  await until(() => again.view().me?.hosting === 'failed');
  assert.equal(again.writer()?.name, 'Ada');
});
test('an answer that never arrives doesn’t lose the key', async () => {
  const { tab, saved } = browser();
  const now = tab();
  plain.service.isLosing = true;
  assert.deepEqual(await now.actions.signUp({ name: 'Rosa', email: 'rosa@example.com', password, host: plain.host }), { problem: 'request_failed' });
  plain.service.isLosing = false;
  const { privateKey } = saved()!;
  assert.deepEqual(await now.actions.logIn({ email: 'rosa@example.com', password, host: plain.host }), { ok: true });
  assert.equal(saved()?.privateKey, privateKey);
});
test('a service that takes no sign-up from this connection says why, and when it will', async (t) => {
  t.after(() => delete plain.service.refusal);
  const { tab, saved } = browser();
  const now = tab();
  const retryAt = Date.UTC(2027, 0, 15) / 1000;
  const limit = 'This connection has reached its limit of new accounts. Log in to an account you have, or try again ';
  for (const [status, body, said] of [
    [
      403,
      { error: 'connection_restricted', connectionType: 'vpn' },
      'New accounts can’t be made over a VPN, proxy, iCloud Private Relay or datacenter connection. Turn it off and try again. After that you can log in from any connection.',
    ],
    [503, { error: 'connection_check_unavailable' }, `${plain.host} can’t check your connection right now. Try again in a few minutes.`],
    [429, { error: 'address_limit', retryAt }, `${limit}after ${day(retryAt)}.`],
    [429, { error: 'address_limit' }, `${limit}later.`],
    // One second more than a date can hold.
    [429, { error: 'address_limit', retryAt: 8_640_000_000_001 }, `${limit}later.`],
  ] as const) {
    plain.service.refusal = { status, body };
    const told = await now.actions.signUp({ name: 'Mary', email: 'mary@example.com', password, host: plain.host });
    assert.ok('problem' in told);
    assert.equal(wentWrong(told.problem, plain.host, false, told.retryAt), said);
    assert.equal(saved(), null, 'nobody has the key that was made for it');
  }
});
test('a node that has given out its profiles for today says when to try again', async () => {
  const retryAt = Date.UTC(2027, 0, 15, 5) / 1000;
  let isFull = true;
  const { tab, away, asked } = browser(new Map(), {
    node: () => 'ws://localhost:9138/key',
    away: (...errand) => (isFull ? Promise.resolve({ retryAt }) : away(...errand)),
  });
  const now = tab();
  assert.deepEqual(await now.actions.signUp({ name: 'Vera', email: 'vera@example.com', password, host: plain.host }), { ok: true });
  await until(() => now.view().me?.hosting === 'full');
  assert.deepEqual([now.view().me?.full, now.view().me?.profile, now.writer()?.name], [{ where: 'account', retryAt }, undefined, 'Vera']);
  isFull = false;
  assert.ok(await now.actions.refresh());
  assert.deepEqual([now.view().me?.hosting, now.view().me?.full, now.view().me?.profile?.page.name], [undefined, undefined, 'Vera']);
  assert.equal(asked[0].errand, 'new', 'it is still the first profile of this key');
  // The reader's own node can have such a limit too, and then it isn't the account that refused.
  isFull = true;
  assert.equal(await now.actions.move('node'), false);
  assert.deepEqual([now.view().me?.full, now.view().me?.profile?.where], [{ where: 'node', retryAt }, 'account']);
  isFull = false;
  assert.ok(await now.actions.retry());
  assert.equal(now.view().me?.profile?.where, 'node');
});
test('only the daily limit counts as one', () => {
  const refused = (data: unknown) => Object.assign(Error('Conflict'), { code: -32004, data });
  assert.equal(fullUntil(refused({ limit: 'newFreeCommunitiesPerDay', retryAt: 1799989200 })), 1799989200);
  for (const error of [
    refused({ limit: 'maxHostedCommunities' }),
    refused({ limit: 'newFreeCommunitiesPerDay' }),
    refused({ limit: 'newFreeCommunitiesPerDay', retryAt: 8_640_000_000_001 }),
    refused(undefined),
    Error('service'),
    undefined,
  ])
    assert.equal(fullUntil(error), undefined);
});
test('trying again asks the node that was full for the same thing', async () => {
  const retryAt = Date.UTC(2027, 0, 15, 5) / 1000;
  const own = 'ws://127.0.0.1:10';
  let isFull = true;
  const nodes = new Map<string, Profile>();
  const { tab, away, asked } = browser(nodes, {
    node: () => own + '/key',
    away: (...errand) => (isFull ? Promise.resolve({ retryAt }) : away(...errand)),
  });
  const now = tab();
  // Without an account, the node that they picked is the only one there is.
  await now.actions.create('Olga');
  await now.actions.confirm();
  assert.equal(await now.actions.move('node'), false);
  assert.equal(await now.actions.retry(), false);
  assert.deepEqual(now.view().me?.full, { where: 'node', retryAt });
  isFull = false;
  assert.ok(await now.actions.retry());
  assert.deepEqual([now.view().me?.hosting, now.view().me?.profile?.where, asked.at(-1)?.errand], [undefined, 'node', 'move']);
  assert.ok(await now.actions.retry());
  assert.equal(asked.at(-1)?.errand, 'open', 'it doesn’t move twice');

  // With one, it still isn't the account that they picked. This also ends a profile that was taken down.
  assert.ok(await now.actions.unpublish());
  assert.deepEqual(await now.actions.signUp({ name: 'Olga', email: 'olga@example.com', password, host: plain.host }), { ok: true });
  isFull = true;
  assert.equal(await now.actions.move('node'), false);
  isFull = false;
  assert.ok(await now.actions.retry());
  assert.deepEqual([now.view().me?.profile?.where, [...nodes.keys()]], ['node', [own]]);
  assert.ok(await now.actions.refresh(), 'it is no longer hidden');
});
test('an edit that a full node refused is kept until a node has it', async () => {
  const retryAt = Date.UTC(2027, 0, 15, 5) / 1000;
  const typed = { name: 'Nora B.', about: 'Reads letters.', picture: 'https://example.com/nora.png' };
  const nodes = new Map<string, Profile>();
  let isFull = false;
  // The node has lost the profile, and makes no new one today.
  const { tab, away } = browser(nodes, {
    node: () => 'ws://127.0.0.1:10/key',
    away: (...given) => (isFull ? Promise.resolve(given[2] === 'edit' ? 'none' : { retryAt }) : away(...given)),
  });
  const now = tab();
  await now.actions.signUp({ name: 'Nora', email: 'nora@example.com', password, host: plain.host });
  await until(() => !!now.view().me?.profile);
  const { retry, refresh, move, edit } = now.actions;
  const rename = () => edit({ name: 'Nora C.', about: '', picture: '' });
  for (const [meanwhile, next, name] of [
    [undefined, retry, 'Nora B.'],
    // Without a profile, the form only asks for the name.
    [rename, retry, 'Nora C.'],
    // The page asks again whenever it opens.
    [refresh, retry, 'Nora B.'],
    [undefined, refresh, 'Nora B.'],
    [undefined, () => move('node'), 'Nora B.'],
  ] as const) {
    nodes.clear();
    isFull = true;
    assert.equal(await edit(typed), false);
    await meanwhile?.();
    assert.equal(now.view().me?.hosting, 'full');
    isFull = false;
    assert.ok(await next());
    const { name: own, profile } = now.view().me!;
    assert.deepEqual([own, profile?.page.name, profile?.page.about, profile?.page.picture], [name, name, typed.about, typed.picture]);
  }
});
test('a refused move can still be tried again when the node was gone for a moment', async () => {
  const retryAt = Date.UTC(2027, 0, 15, 5) / 1000;
  let state: 'full' | 'gone' | 'on' = 'full';
  const { tab, away, asked } = browser(new Map(), {
    node: () => 'ws://127.0.0.1:10/key',
    away: (...given) => (state === 'on' ? away(...given) : state === 'full' ? Promise.resolve({ retryAt }) : Promise.reject(Error('service'))),
  });
  const now = tab();
  await now.actions.create('Olga');
  await now.actions.confirm();
  assert.equal(await now.actions.move('node'), false);
  state = 'gone';
  assert.equal(await now.actions.retry(), false);
  assert.equal(now.view().me?.hosting, 'failed');
  state = 'on';
  // Opening the page doesn't move anything.
  assert.equal(await now.actions.refresh(), false);
  assert.equal(asked.length, 0);
  assert.ok(await now.actions.retry());
  assert.deepEqual([now.view().me?.profile?.where, asked[0].errand], ['node', 'move']);
});
test('a move that a node didn’t answer is tried again as that move', async () => {
  let isGone = false;
  let takesKey = true;
  const own = 'ws://127.0.0.1:10/key';
  const { tab, away, asked } = browser(new Map(), {
    node: () => own,
    away: (...given) => (given[0] !== own || !isGone ? away(...given) : Promise.reject(Error(takesKey ? 'service' : 'refused'))),
  });
  const now = tab();
  const { move, retry, refresh } = now.actions;
  const shows = () => [now.view().me?.hosting, now.view().me?.moving, now.view().me?.profile?.where];
  await now.actions.signUp({ name: 'Greta', email: 'greta@example.com', password, host: plain.host });
  await until(() => !!now.view().me?.profile);

  isGone = true;
  assert.equal(await move('node'), false);
  assert.deepEqual(shows(), ['failed', 'node', 'account'], 'it names the node that didn’t answer');
  assert.equal(await retry(), false);
  assert.deepEqual(shows(), ['failed', 'node', 'account']);
  isGone = false;
  assert.ok(await retry());
  assert.deepEqual(shows(), [undefined, undefined, 'node']);
  await until(() => asked.at(-1)?.errand === 'delete');

  // Opening the page shows the profile where it is, and moves nothing.
  assert.ok(await move('account'));
  isGone = true;
  assert.equal(await move('node'), false);
  isGone = false;
  assert.ok(await refresh());
  assert.ok(await retry());
  assert.deepEqual(shows(), [undefined, undefined, 'account']);

  // Trying again can’t help when the node doesn’t take the key.
  [isGone, takesKey] = [true, false];
  assert.equal(await move('node'), false);
  assert.deepEqual(shows(), ['refused', 'node', 'account']);
  assert.ok(await retry());
  assert.deepEqual(shows(), [undefined, undefined, 'account']);
});
test('a move to a node that wasn’t kept asks for its address again', async () => {
  const retryAt = Date.UTC(2027, 0, 15, 5) / 1000;
  // The guide keeps the address of a node only if the move worked.
  for (const kept of ['', 'ws://127.0.0.1:11/older'])
    for (const answer of [() => Promise.resolve({ retryAt }), () => Promise.reject<never>(Error('service'))]) {
      let saved = 'ws://127.0.0.1:10/key';
      const { tab, away, asked } = browser(new Map(), { node: () => saved, away: (...given) => (given[0] === 'ws://127.0.0.1:10/key' ? answer() : away(...given)) });
      const now = tab();
      await now.actions.create('Rosa');
      await now.actions.confirm();
      assert.equal(await now.actions.move('node'), false);
      saved = kept;
      assert.equal(await now.actions.retry(), 'address');
      assert.equal(asked.length, 0);
      assert.equal(now.view().me?.profile, undefined, 'it went nowhere else');
    }
});
test('a refused move is over once the reader chooses something else', async () => {
  const retryAt = Date.UTC(2027, 0, 15, 5) / 1000;
  const own = 'ws://127.0.0.1:10/key';
  let atAccount: 'gone' | 'on' = 'on';
  let takesKey = true;
  // Their own node is full for the day.
  const start = async (name: string) => {
    const { tab, away, asked } = browser(new Map(), {
      node: () => own,
      away: (...given) => {
        if (given[0] === own) return takesKey ? Promise.resolve({ retryAt }) : Promise.reject(Error('refused'));
        return atAccount === 'on' ? away(...given) : Promise.reject(Error('service'));
      },
    });
    const now = tab();
    await now.actions.create(name);
    await now.actions.confirm();
    assert.equal(await now.actions.move('node'), false);
    assert.equal(now.view().me?.hosting, 'full');
    return { now, asked, signUp: () => now.actions.signUp({ name, email: `${name}@example.com`, password, host: plain.host }) };
  };
  // An account comes with a profile.
  const agnes = await start('agnes');
  assert.deepEqual(await agnes.signUp(), { ok: true });
  await until(() => agnes.now.view().me?.profile?.where === 'account');
  // They ask their node, which is still full, and then only edit the profile. That failed, and says nothing about moving.
  assert.equal(await agnes.now.actions.move('node'), false);
  atAccount = 'gone';
  assert.equal(await agnes.now.actions.edit({ name: 'Agnes', about: 'Reads maps.', picture: '' }), false);
  assert.equal(agnes.now.view().me?.hosting, 'failed');
  atAccount = 'on';
  assert.ok(await agnes.now.actions.retry());
  assert.equal(agnes.now.view().me?.profile?.where, 'account');

  // They pick the account instead, which doesn’t answer at first.
  const clara = await start('clara');
  atAccount = 'gone';
  await clara.signUp();
  await until(() => clara.now.view().me?.hosting === 'failed');
  assert.equal(await clara.now.actions.move('node'), false);
  assert.equal(await clara.now.actions.move('account'), false);
  atAccount = 'on';
  assert.ok(await clara.now.actions.retry());
  assert.equal(clara.now.view().me?.profile?.where, 'account');

  // Their node no longer takes the key, so trying it again can’t help.
  const edith = await start('edith');
  atAccount = 'gone';
  await edith.signUp();
  await until(() => edith.now.view().me?.hosting === 'failed');
  assert.equal(await edith.now.actions.move('node'), false);
  takesKey = false;
  assert.equal(await edith.now.actions.retry(), false);
  assert.equal(edith.now.view().me?.hosting, 'refused');
  atAccount = 'on';
  assert.ok(await edith.now.actions.refresh());
  assert.equal(edith.now.view().me?.profile?.where, 'account');
});
test('trying again after a sign-up doesn’t take a profile over', async () => {
  const retryAt = Date.UTC(2027, 0, 15, 5) / 1000;
  let isFull = true;
  const { tab, away, asked } = browser(new Map(), { away: (...errand) => (isFull ? Promise.resolve({ retryAt }) : away(...errand)) });
  const now = tab();
  await now.actions.signUp({ name: 'Ines', email: 'ines@example.com', password, host: plain.host });
  await until(() => now.view().me?.hosting === 'full');
  isFull = false;
  assert.ok(await now.actions.retry());
  assert.deepEqual([now.view().me?.profile?.where, asked.map(({ errand }) => errand)], ['account', ['new']]);
});
test('a second step, and a service that isn’t there', async () => {
  const { tab } = browser();
  const now = tab();
  await now.actions.signUp({ name: 'Lise', email: 'lise@example.com', password, host: plain.host });
  plain.service.accounts.get('lise@example.com')!.mfa = '123456';
  const phone = browser().tab();
  const login = { email: 'lise@example.com', password, host: plain.host };
  assert.deepEqual(await phone.actions.logIn(login), { problem: 'mfa_required' });
  assert.deepEqual(await phone.actions.logIn({ ...login, code: '1' }), { problem: 'invalid_mfa' });
  assert.deepEqual(await phone.actions.logIn({ ...login, code: '123456' }), { ok: true });
  // Its profile couldn't be read, so it has no name yet.
  assert.equal(phone.view().me?.unnamed, true);
  assert.ok(await phone.actions.edit({ name: 'Lise', about: '', picture: '' }));
  assert.equal(phone.view().me?.unnamed, undefined);
  assert.deepEqual(await browser().tab().actions.service('127.0.0.1:9'), { problem: 'request_failed' });
  assert.deepEqual(await browser().tab().actions.service('not a host'), { problem: 'invalid_service' });
});

test('a profile moves to the reader’s own node and back', async () => {
  const nodes = new Map<string, Profile>();
  const own = 'ws://127.0.0.1:10';
  const { tab, asked } = browser(nodes, { node: () => own + '/key' });
  const now = tab();
  await now.actions.signUp({ name: 'Ada', email: 'moving@example.com', password, host: plain.host });
  await until(() => !!now.view().me?.profile);
  assert.ok(await now.actions.move('node'));
  assert.equal(now.view().me?.profile?.where, 'node');
  assert.deepEqual([...nodes.keys()], [own], 'the old one is gone');
  assert.deepEqual(
    asked.slice(-2).map(({ errand }) => errand),
    ['move', 'delete'],
  );
  // It stays on that node when the account goes.
  assert.ok(await now.actions.logOut(true));
  assert.equal(now.view().me?.profile?.where, 'node');
  assert.ok(await now.actions.unpublish());
  assert.equal(now.view().me?.profile, undefined);
  assert.equal(await now.actions.refresh(), false, 'nothing makes a new one until its owner asks');
});
test('a session that ended elsewhere asks for another log-in, and loses nothing', async () => {
  const nodes = new Map<string, Profile>();
  let isEnded = false;
  const kept = browser(nodes).tab;
  const first = kept();
  const login = { email: 'ended@example.com', password, host: plain.host };
  await first.actions.signUp({ name: 'Ada', ...login });
  await until(() => !!first.view().me?.profile);
  const phone = browser(nodes, {
    away: () => (isEnded ? Promise.reject(Error('refused')) : Promise.resolve(nodes.get(node)!)),
  }).tab();
  await phone.actions.logIn(login);
  isEnded = true;
  assert.equal(await phone.actions.refresh(), false);
  assert.deepEqual([phone.view().me?.hosting, phone.view().me?.profile?.page.name], ['refused', 'Ada']);
  isEnded = false;
  assert.deepEqual(await phone.actions.logIn(login), { ok: true });
  assert.deepEqual([phone.view().me?.hosting, phone.view().earlier], [undefined, []]);
});
test('notes show up at once, and can be taken back', async () => {
  const { tab } = browser();
  const now = tab();
  await now.actions.signUp({ name: 'Ada', email: 'notes@example.com', password, host: plain.host });
  await until(() => !!now.view().me?.profile);
  assert.ok(await now.actions.post(' Hello '));
  assert.deepEqual(
    now.view().me?.profile?.page.notes.map(({ cid, text }) => [cid, text]),
    [['note-1', 'Hello']],
  );
  assert.ok(await now.actions.erase('note-1'));
  assert.deepEqual(now.view().me?.profile?.page.notes, []);
});
test('a Mac that has the profile keeps the key to it', async () => {
  let page: Profile | null = null;
  const home: Home = {
    own: () => page && { where: 'mac', page },
    create: (about) => {
      page = { key: 'k', notes: [], since: 1, seen: 2, ...about };
      return Promise.resolve(true);
    },
    edit: (about) => {
      if (page) page = { ...page, ...about };
      return Promise.resolve(true);
    },
    post: () => Promise.resolve(true),
    erase: () => Promise.resolve(true),
    remove: () => {
      page = null;
      return Promise.resolve(true);
    },
  };
  const nodes = new Map<string, Profile>();
  const address = 'ws://localhost:9138/key';
  let answer = '';
  const { tab, away } = browser(nodes, {
    home,
    node: () => (answer ? address : ''),
    away: (...errand) => (answer ? Promise.reject(Error(answer)) : away(...errand)),
  });
  const now = tab();
  await now.actions.create('Ada');
  await now.actions.confirm();
  assert.ok(await now.actions.move('mac'));
  assert.equal(now.view().me?.profile?.where, 'mac');
  assert.equal(await now.actions.remove(), false);
  assert.deepEqual(await now.actions.logIn({ email: 'grace@example.com', password, host: plain.host }), { problem: 'hosted_here' });
  assert.ok(now.writer());
  assert.ok(await now.actions.edit({ name: 'Ada L.', about: 'Here', picture: '' }));
  // It stays when the reader's own node doesn't answer, or refuses the key.
  assert.equal(await now.actions.move('node'), false, 'there is no node');
  for (const [problem, said] of [
    ['refused', 'refused'],
    ['service', 'service'],
  ]) {
    answer = problem;
    assert.deepEqual(await now.actions.checkNode(address), { problem: said });
    assert.equal(await now.actions.move('node'), false);
    assert.equal(now.view().me?.profile?.where, 'mac');
  }
  answer = '';
  assert.deepEqual(await now.actions.checkNode('ws://192.168.1.20:9138/key'), { problem: 'address' });
  assert.deepEqual(await now.actions.checkNode(address), { ok: true });
  // With an account, it can go there.
  await now.actions.signUp({ name: 'Ada L.', email: 'mac@example.com', password, host: plain.host });
  assert.ok(await now.actions.move('account'));
  assert.equal(page, null);
  assert.deepEqual([now.view().me?.profile?.where, now.view().me?.profile?.page.about], ['account', 'Here']);
});
