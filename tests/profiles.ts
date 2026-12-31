// A profile and its copies, on a private network on this Mac.
//
//     corepack yarn test:profiles
//
// Four computers, each with the program that comes with the Mac app: the owner,
// a follower, and two strangers. They only know a router. Nothing leaves this Mac.
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { askAway } from '../profiles/away.ts';
import { allOff, Computer, newKey, serverOn, step, texts } from './computer.ts';

try {
  const { privateKey, author: key } = await newKey();
  const [owner, follower] = [new Computer('owner'), new Computer('follower')];
  await Promise.all([owner.on(), follower.on()]);
  step('Two nodes started');
  const made = await owner.host.create({ name: 'Ada', about: 'Keeps old novels', picture: '' }, privateKey);
  assert.deepEqual([made.key, made.name, made.about, made.notes], [key, 'Ada', 'Keeps old novels', []]);
  step('A profile, made on the owner’s computer');
  const [first] = (await owner.host.post('I keep the 1831 Frankenstein.')).notes;
  assert.equal(first.text, 'I keep the 1831 Frankenstein.');
  // Notes are in order by the second.
  await pause(1100);
  assert.deepEqual(texts(await owner.host.post('And a second note.')), ['And a second note.', 'I keep the 1831 Frankenstein.']);
  assert.deepEqual(texts(await owner.host.erase(first.cid)), ['And a second note.']);
  assert.equal((await owner.host.edit({ name: 'Ada L.', about: '', picture: 'https://example.com/ada.png' })).name, 'Ada L.');
  step('Two notes, one deleted, and another name');

  await assert.rejects(follower.host.look('nonsense'), /address/);
  const looked = await follower.host.look(key);
  assert.deepEqual([looked.name, looked.picture], ['Ada L.', 'https://example.com/ada.png']);
  step('Somebody looked it up through the router');
  await follower.host.follow(key);
  const heard = await follower.hears('followed', (p) => p.name === 'Ada L.');
  assert.ok(heard.event === 'followed' && Object.keys(heard.kept.records).length === 2 && heard.kept.files.length === 1);
  const { notes } = await owner.host.post('A third note.');
  const latest = await follower.hears('followed', (p) => texts(p).includes('A third note.'));
  assert.equal(notes.length, 2);
  assert.ok(latest.event === 'followed');
  step('A follower keeps a copy, and gets the next note');

  await owner.off();
  step('The owner’s computer is off');
  const stranger = await new Computer('stranger').on();
  const seen = await stranger.host.look(key);
  assert.deepEqual(texts(seen), ['A third note.', 'And a second note.']);
  assert.equal(seen.seen, latest.profile.seen);
  step('A stranger still finds the profile, from the follower');
  await stranger.off();

  await follower.off();
  await follower.on();
  await follower.host.follow(key, latest.kept);
  await pause(3000);
  const another = await new Computer('another').on();
  assert.deepEqual(texts(await another.host.look(key)), ['A third note.', 'And a second note.']);
  step('Also after the follower’s computer was off');

  await owner.on();
  assert.equal((await owner.host.resume(privateKey)).notes.length, 2);
  await owner.host.post('Back again.');
  await follower.hears('followed', (p) => texts(p).includes('Back again.'));
  step('The owner is back, and the follower hears it');
  await owner.off();

  // The same key on another Mac, without anything else from the old one.
  const replaced = await new Computer('replacement').on();
  await replaced.host.create({ name: 'Ada', about: 'On a new Mac', picture: '' }, privateKey);
  await replaced.host.post('This is my new Mac.');
  await follower.hears('followed', (p) => p.about === 'On a new Mac' && texts(p)[0] === 'This is my new Mac.');
  step('A saved key took the profile to another computer');
  await replaced.host.remove();
  await follower.hears('followed', (p) => p.name === 'Deleted profile' && !p.notes.length);
  step('Deleted, and the follower has the empty version');

  // A profile on the reader's own server stays online while their Mac is off.
  const always = await new Computer('server').on();
  const { rpc, off } = await serverOn(always);
  const other = await newKey();
  const laptop = await new Computer('laptop', rpc).on();
  await laptop.host.create({ name: 'Grace', about: '', picture: '' }, other.privateKey);
  await laptop.host.post('This is on my server.');
  await laptop.off();
  assert.deepEqual(texts(await follower.host.look(other.author)), ['This is on my server.']);
  await laptop.on();
  assert.deepEqual(texts(await laptop.host.resume(other.privateKey)), ['This is on my server.']);
  await laptop.host.remove();
  await laptop.off();
  step('The same on a server of one’s own, with the Mac off');

  // From a browser, or with an account: the node signs the profile, and the owner only says that it may.
  const account = await newKey();
  const emmy = { name: 'Emmy', about: 'Algebra', picture: '' };
  const ask = (errand: Parameters<typeof askAway>[2], about = emmy) => askAway(rpc, account.privateKey, errand, about);
  assert.equal(await ask('read'), 'none');
  const begun = await ask('new');
  assert.ok(typeof begun === 'object' && 'key' in begun);
  assert.deepEqual([begun.key, begun.name, begun.about], [account.author, 'Emmy', 'Algebra']);
  assert.ok(begun.since > 0);
  assert.equal((await follower.host.look(account.author)).name, 'Emmy');
  const changed = await ask('edit', { ...emmy, name: 'Emmy N.', picture: 'https://example.com/emmy.png' });
  assert.ok(typeof changed === 'object' && 'key' in changed && changed.name === 'Emmy N.' && changed.since === begun.since);
  const read = await ask('read');
  assert.ok(typeof read === 'object' && 'key' in read && read.picture === 'https://example.com/emmy.png');
  assert.equal(await ask('delete'), 'none');
  assert.equal(await ask('read'), 'none');
  await assert.rejects(askAway(rpc.replace(/\/[^/]*$/, '/wrong'), account.privateKey, 'read', emmy), /^Error: refused$/);
  await off();
  await assert.rejects(ask('read'), /^Error: service$/);
  step('A profile that a node keeps for an account: made, found by others, changed and deleted');
} finally {
  await allOff();
}
