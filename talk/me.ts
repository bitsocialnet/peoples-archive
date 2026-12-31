// The name and key that somebody writes with, their account, and their profile. The web
// app has one of these in its page, and the Mac app in its main process.
//
// An account (BSIP-26) keeps the key for its owner, locked with their password, so that
// they can log in anywhere. The service that has it also runs their profile (BSIP-14).
// Neither is needed: whoever has the key can write without an account, and can move
// their profile to a node of their own.
import type { AccountService } from '@bitsocial/account-client';
import type { Answered, Errand } from '../profiles/away.ts';
import { MAX_NOTE, readAbout } from '../profiles/profile.ts';
import type { About, Profile } from '../profiles/profile.ts';
import type { Earlier, Identity, Me, Told, Where } from '../src/bridge.ts';
import { isTime } from '../src/lib/format.ts';
import { isNode } from '../src/lib/network.ts';
import { isPrivateKey, keyFile, newPrivateKey, publicKeyOf, readKeyFile } from './key.ts';
import type { Writer } from './key.ts';

// The service that every Bitsocial app uses unless its reader picks another. It is the same as in
// `@bitsocial/account-client`, which only loads once somebody signs up or logs in.
const STANDARD = 'rpc.bitsocialforge.com';

type Account = { service: AccountService; email: string };
type Own = Writer & {
  kept: boolean;
  backedUp: boolean;
  unnamed?: true;
  account?: Account & { token: string };
  // A sign-up that isn't finished. `code` is whether the service sent one.
  pending?: Account & { code: boolean };
  // The key was made for this account, so it can't have a profile anywhere yet.
  fresh?: true;
  // The reader took their profile down. Nothing makes a new one until they ask.
  hidden?: true;
  profile?: { where: 'account' | 'node'; page: Profile };
};
type Saved = { own: Own | null; earlier: Writer[]; host: string };

// A profile that runs on this Mac, or that this Mac put on the reader's own node.
export type Home = {
  own: () => { where: 'node' | 'mac'; page: Profile } | null;
  create: (about: About, server: boolean) => Promise<boolean>;
  edit: (about: About) => Promise<boolean>;
  post: (text: string) => Promise<boolean>;
  erase: (cid: string) => Promise<boolean>;
  remove: () => Promise<boolean>;
};
export type Env = {
  saved?: string;
  // Reads and writes in one step, and gives what is saved now.
  change: (next: (now: string | undefined) => string) => Promise<string>;
  changed: () => void;
  saveAs: (text: string, name: string) => boolean | Promise<boolean>;
  // Another account service to start with.
  standard?: string;
  // The reader's own Bitsocial node, if they have one.
  node: () => string;
  away: (address: string, privateKey: string, errand: Errand, about: About) => Promise<Answered>;
  // Posts to the reader's own profile, and gives the note's ID. The other one takes a note back.
  say: (key: string, text: string) => Promise<string | undefined>;
  takeBack: (key: string, cid: string) => Promise<boolean>;
  home?: Home;
};

const nameIn = (v: unknown): string => readAbout({ name: v }).name;
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const isWriter = (v: unknown): v is Writer => isObject(v) && !!v.name && typeof v.key === 'string' && isPrivateKey(v.privateKey);
const isAccount = (v: unknown): v is Account => isObject(v) && typeof v.email === 'string' && isObject(v.service) && typeof v.service.api === 'string';
// Before there were accounts, only a name and a key were saved, and `kept` meant that the reader has the file.
function read(text = ''): Saved {
  let saved: unknown;
  try {
    saved = JSON.parse(text);
  } catch {}
  if (!isObject(saved)) return { own: null, earlier: [], host: '' };
  const { earlier, host, account, pending, profile, unnamed, fresh, hidden, ...rest } = saved;
  const kept = rest.kept === true;
  const own: Own | null = !isWriter(rest)
    ? null
    : {
        name: rest.name,
        key: rest.key,
        privateKey: rest.privateKey,
        kept,
        backedUp: typeof saved.backedUp === 'boolean' ? saved.backedUp : kept,
        ...(unnamed === true && { unnamed }),
        ...(fresh === true && { fresh }),
        ...(hidden === true && { hidden }),
        ...(isAccount(account) && 'token' in account && { account: account as Own['account'] }),
        ...(isAccount(pending) && { pending: pending as Own['pending'] }),
        ...(isObject(profile) && isObject(profile.page) && { profile: profile as Own['profile'] }),
      };
  return { own, earlier: Array.isArray(earlier) ? earlier.filter(isWriter) : [], host: typeof host === 'string' ? host : '' };
}
const write = ({ own, earlier, host }: Saved): string =>
  own || earlier.length || host ? JSON.stringify({ ...own, ...(earlier.length && { earlier }), ...(host && { host }) }) : '';

// The same, without these.
function without<T extends object, K extends keyof T>(all: T, ...names: K[]): Omit<T, K> {
  const rest = { ...all };
  for (const name of names) delete rest[name];
  return rest;
}
class Problem extends Error {}
const hostOf = (typed: string) =>
  typed
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/$/, '')
    .toLowerCase();

// The package is large, and most readers never need it.
const client = () => import('@bitsocial/account-client');
async function accounts() {
  // Browsers offer encryption only on a secure page.
  if (!globalThis.crypto?.subtle) throw new Problem('insecure_page');
  const all = await client();
  const sign = async (key: string, message: string) => {
    const signer = await all.importAccountSigner(key);
    const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', signer.key, new TextEncoder().encode(message)));
    return { publicKey: signer.publicKey, signature: btoa(String.fromCharCode(...signature)) };
  };
  return { ...all, ...all.accountClient('peoples-archive', sign) };
}
// Never what the error says, which could have a secret in it.
async function told(work: () => Promise<void>): Promise<Told> {
  try {
    await work();
    return { ok: true };
  } catch (error) {
    const retryAt = error instanceof Error && 'retryAt' in error ? error.retryAt : undefined;
    return { problem: await problemOf(error), ...(isTime(retryAt) && { retryAt }) };
  }
}
const problemOf = async (error: unknown): Promise<string> => (error instanceof Problem ? error.message : (await client()).getForgeAccountErrorCode(error));
const end = async ({ service, token }: { service: AccountService; token: string }) => {
  await (await client()).logOutOnForge(service, token).catch(() => {});
};

export function openMe({ saved, change, changed, saveAs, standard, node, away, say, takeBack, home }: Env): {
  view: () => { me: Me | null; earlier: Earlier[]; service: string };
  writer: () => Writer | undefined;
  load: (saved: string) => void;
  actions: Identity;
} {
  let now = read(saved);
  let hosting: Me['hosting'];
  let full: Me['full'];
  // Where the last thing that was asked would have put the profile, if that was a move.
  let moving: Me['moving'];
  // What to ask again: what a full node refused, or a move that a node didn’t answer.
  let asked: { errand: Errand; where: 'account' | 'node'; address: string; key: string } | undefined;
  // What the reader typed for a profile that its node had lost, until a node has it.
  let draft: { key: string; about: About } | undefined;
  // An account that was opened here, while its owner decides about the key that it would replace.
  let opened: (Account & { token: string; privateKey: string; key: string }) | undefined;

  // It counts only once this device has written it down. Another tab may have changed it since, so each
  // step starts from what is saved, and one that no longer fits changes nothing.
  const set = async (step: (at: Saved) => Partial<Saved> | undefined): Promise<boolean> => {
    let done = false;
    try {
      now = read(
        await change((text = '') => {
          const at = read(text);
          const next = step(at);
          done = next !== undefined;
          return next ? write({ ...at, ...next }) : text;
        }),
      );
    } catch {
      return false;
    }
    changed();
    return done;
  };
  // Only for the key that is on the screen, or the one that is named.
  const setThis = async (step: (at: Own) => Own | null, key = now.own?.key): Promise<boolean> =>
    set((at) => (at.own && at.own.key === key ? { own: step(at.own) } : undefined));
  const saveFile = async (writer: Writer | null | undefined): Promise<boolean> => {
    if (!writer) return false;
    const { name, text } = keyFile(writer);
    return saveAs(text, name);
  };
  const { own: homeOwn } = home ?? { own: () => null };

  // The profile, where it is now. The Mac app looks after its own.
  const pageOf = ({ name, key, profile }: Own): About => readAbout({ ...(homeOwn()?.page ?? profile?.page ?? (draft?.key === key ? draft.about : undefined)), name });
  const addressOf = ({ account }: Own, where: Where): string =>
    where === 'node' ? node() : account?.service.node ? `${account.service.node.replace(/\/$/, '')}/${account.token}` : '';
  const ask = async (errand: Errand, where?: 'account' | 'node', about?: About): Promise<boolean> => {
    const { own } = now;
    if (!own || hosting === 'busy') return false;
    const at = where ?? own.profile?.where ?? 'account';
    moving = errand === 'move' ? at : undefined;
    // Anything else ends what there was to ask again.
    if (asked?.errand !== errand || asked.where !== at) asked = undefined;
    const address = addressOf(own, at);
    hosting = address ? 'busy' : 'failed';
    changed();
    if (!address) return false;
    let answer: Answered;
    try {
      answer = await away(address, own.privateKey, errand, about ?? pageOf(own));
    } catch (error) {
      hosting = error instanceof Error && error.message === 'refused' ? 'refused' : 'failed';
      asked = hosting === 'refused' ? undefined : errand === 'move' ? { errand, where: at, address, key: own.key } : asked;
      changed();
      return false;
    }
    if (typeof answer === 'object' && 'retryAt' in answer) {
      hosting = 'full';
      full = { where: at, retryAt: answer.retryAt };
      asked = { errand, where: at, address, key: own.key };
      changed();
      return false;
    }
    hosting = answer === 'elsewhere' ? answer : undefined;
    asked = undefined;
    const page = typeof answer === 'object' ? answer : undefined;
    if (page) draft = undefined;
    return (
      (await setThis(
        (all) => ({
          ...without(all, 'fresh', 'profile', ...(page ? (['unnamed', 'hidden'] as const) : [])),
          ...(page && { name: page.name || all.name, profile: { where: at, page } }),
        }),
        own.key,
      )) && answer !== 'elsewhere'
    );
  };
  // Another node may have it already, and a new account gets one.
  const refresh = async (): Promise<boolean> => {
    const { own } = now;
    if (!own?.kept || own.hidden || own.unnamed || homeOwn()) return false;
    // The same again if there is something to ask, but nothing moves before the reader says so.
    if (asked?.key === own.key && !own.profile) return asked.errand !== 'move' && ask(asked.errand, asked.where);
    if (!own.account && own.profile?.where !== 'node') return false;
    return ask(own.fresh ? 'new' : 'open');
  };

  const open = async (key: string, account: Account, token: string): Promise<void> => {
    asked = undefined;
    const done = await setThis((all) => ({ ...without(all, 'pending'), kept: true, account: { ...account, token } }), key);
    if (done) return;
    await end({ ...account, token });
    throw new Problem('key_changed');
  };
  // The service that was used last is the one to offer next.
  const remember = ({ host }: AccountService) => set(() => ({ host: host === hostOf(standard || STANDARD) ? '' : host }));
  const accept = (): Promise<Told> =>
    told(async () => {
      if (!opened) throw new Problem('key_changed');
      const { privateKey, key, token, ...account } = opened;
      opened = undefined;
      const { own } = now;
      const isDone = await set((at) => {
        if (at.own?.key !== own?.key) return undefined;
        if (at.own?.key === key) return { own: at.own };
        const { name = '', privateKey: old = '', kept } = at.own ?? {};
        const again = at.earlier.find((e) => e.key === key);
        return {
          own: { name: again?.name ?? 'Reader', key, privateKey, kept: false, backedUp: false, ...(!again && { unnamed: true as const }) },
          earlier: [...at.earlier.filter((e) => e.key !== key), ...(at.own && kept ? [{ name, key: at.own.key, privateKey: old }] : [])],
        };
      });
      if (!isDone) {
        await end({ ...account, token });
        throw new Problem('key_changed');
      }
      hosting = undefined;
      await open(key, account, token);
      await remember(account.service);
      // Their name is on their profile.
      await ask('read', 'account');
      if (now.own?.unnamed && now.own.profile) await setThis((all) => without(all, 'unnamed'));
    });

  const checkNode = async (address: string): Promise<Told> => {
    const { own } = now;
    if (!own?.kept || !address || !isNode(address)) return { problem: 'address' };
    try {
      await away(address, own.privateKey, 'read', pageOf(own));
      return { ok: true };
    } catch (error) {
      return { problem: error instanceof Error && error.message === 'refused' ? 'refused' : 'service' };
    }
  };

  const actions: Identity = {
    create: async (typed) => {
      const name = nameIn(typed);
      if (!name) return false;
      const privateKey = newPrivateKey();
      const key = await publicKeyOf(privateKey);
      // A key that was made before, but not confirmed, only gets the new name.
      const made = await set(({ own }) =>
        own?.kept ? undefined : { own: { key: own?.key ?? key, privateKey: own?.privateKey ?? privateKey, name, kept: false, backedUp: false } },
      );
      return made && saveFile(now.own);
    },
    save: async () => (await saveFile(now.own)) && (!now.own?.kept || setThis((at) => ({ ...at, backedUp: true }))),
    confirm: () => setThis((all) => ({ ...without(all, 'pending'), kept: true, backedUp: true })),
    restore: async (file) => {
      const found = readKeyFile(String(file).slice(0, 10_000));
      if (!found) return false;
      const { privateKey } = found;
      const next: Own = { name: nameIn(found.name) || 'Reader', key: await publicKeyOf(privateKey), privateKey, kept: true, backedUp: true };
      // Whoever has the file can always have this one back, but not one that was never saved.
      return set(({ own }) => (own?.kept && own.privateKey !== privateKey ? undefined : { own: own?.kept ? { ...own, name: next.name, backedUp: true } : next }));
    },
    // It may be gone already, and then that is fine too.
    remove: async () => {
      const { own } = now;
      // This Mac needs the key for as long as it has the profile.
      if (homeOwn()) return false;
      const done = await set((at) => (at.own && at.own.key !== own?.key ? undefined : { own: null }));
      if (done && own?.account) void end(own.account);
      if (done) hosting = undefined;
      return done;
    },

    service: async (host) => {
      try {
        const found = await (await accounts()).discoverAccountService(host);
        const { type, sitekey } = found.antispam ?? {};
        return type && type !== 'turnstile' ? { problem: 'unsupported_antispam' } : { host: found.host, ...(sitekey && { sitekey }) };
      } catch (error) {
        return { problem: await problemOf(error) };
      }
    },
    signUp: ({ name: typed, email: at, password, host, check }) =>
      told(async () => {
        const name = nameIn(typed);
        if (!name) throw new Problem('name');
        const all = await accounts();
        const email = all.normalizeEmail(at);
        all.normalizePassword(password);
        const service = await all.discoverAccountService(host);
        const privateKey = newPrivateKey();
        const key = await publicKeyOf(privateKey);
        const pending = { service, email, code: false };
        // The key is saved first. An answer that never arrives must not leave an account with a key that nobody has.
        const isSaved = await set(({ own }) => ({ own: { ...(own ?? { key, privateKey, kept: false, backedUp: false, fresh: true }), name, pending } }));
        const { own } = now;
        if (!isSaved || !own) throw new Problem('not_saved');
        let token: string;
        try {
          ({ authKey: token } = await all.signUpOnForge({ service, email, password, accountPrivateKey: own.privateKey, turnstileToken: check }));
        } catch (error) {
          const code = all.getForgeAccountErrorCode(error);
          await setThis((all) => {
            const rest = without(all, 'pending');
            if (code === 'email_unverified') return { ...rest, pending: { ...pending, code: true } };
            // The answer may only have been lost, so the next try has to use the same key.
            if (code === 'request_failed') return { ...rest, pending };
            // Refused, so nobody has the key that was made for this.
            return rest.fresh && !rest.kept ? null : rest;
          }, own.key);
          throw error;
        }
        await open(own.key, pending, token);
        await remember(service);
        void refresh();
      }),
    verify: ({ password, code }) =>
      told(async () => {
        const { own } = now;
        if (!own?.pending) throw new Problem('key_changed');
        const { service, email } = own.pending;
        const { authKey } = await (await accounts()).verifyForgeAccount({ service, email, password, code: code.trim(), accountPrivateKey: own.privateKey });
        await open(own.key, { service, email }, authKey);
        await remember(service);
        void refresh();
      }),
    logIn: async ({ email: at, password, host, code }) => {
      let isOther = false;
      const answer = await told(async () => {
        const all = await accounts();
        const email = all.normalizeEmail(at);
        const service = await all.discoverAccountService(host);
        const { authKey: token, privateKey } = await all.logInOnForge({ service, email, password, ...(code && { mfaCode: code }) });
        opened = { service, email, token, privateKey, key: await publicKeyOf(privateKey) };
        isOther = !!now.own?.kept && now.own.key !== opened.key;
        // This Mac would lose the key to the profile that it has.
        if (isOther && homeOwn()) {
          opened = undefined;
          await end({ service, token });
          throw new Problem('hosted_here');
        }
      });
      if ('problem' in answer) return answer;
      return isOther ? { replaces: true } : accept();
    },
    accept,
    cancel: async () => {
      const account = opened;
      opened = undefined;
      if (account) await end(account);
      return true;
    },
    logOut: async (keep) => {
      const { own } = now;
      if (!own?.account || (!keep && homeOwn())) return false;
      const done = await setThis((all) => (keep ? without(all, 'account', ...(all.profile?.where === 'node' ? [] : (['profile'] as const))) : null));
      if (done) {
        hosting = undefined;
        asked = undefined;
        await end(own.account);
      }
      return done;
    },

    refresh,
    // Moving takes a profile over from another node, so only a move that didn’t go through is one again.
    retry: async () => {
      if (asked?.errand !== 'move' || asked.key !== now.own?.key) return refresh();
      // The guide keeps the address of a node only if the move worked. Another node isn’t the one they picked.
      return asked.where === 'node' && asked.address !== node() ? 'address' : actions.move(asked.where);
    },
    edit: async (typed) => {
      const about = readAbout(typed);
      const { own } = now;
      if (!own?.kept || !about.name) return false;
      if (home && homeOwn()) {
        if (!(await home.edit(about))) return false;
      } else if (own.profile) {
        const { where } = own.profile;
        if (!(await ask('edit', where, about))) return false;
        // That node had lost it.
        if (!now.own?.profile) {
          draft = { key: own.key, about };
          await setThis((all) => ({ ...all, name: about.name }), own.key);
          if (!(await ask('open', where))) return false;
        }
      }
      const done = await setThis((all) => ({ ...without(all, 'unnamed'), name: about.name }));
      if (own.unnamed) void refresh();
      return done;
    },
    post: async (typed) => {
      const text = String(typed).trim().slice(0, MAX_NOTE);
      const { own } = now;
      if (!own || !text) return false;
      if (home && homeOwn()) return home.post(text);
      const cid = await say(own.key, text);
      if (!cid) return false;
      const note = { cid, text, at: Math.floor(Date.now() / 1000) };
      return setThis((at) => (at.profile ? { ...at, profile: { ...at.profile, page: { ...at.profile.page, notes: [note, ...at.profile.page.notes] } } } : at));
    },
    erase: async (cid) => {
      const { own } = now;
      if (!own) return false;
      if (home && homeOwn()) return home.erase(cid);
      if (!(await takeBack(own.key, cid))) return false;
      return setThis((at) =>
        at.profile ? { ...at, profile: { ...at.profile, page: { ...at.profile.page, notes: at.profile.page.notes.filter((n) => n.cid !== cid) } } } : at,
      );
    },
    checkNode,
    move: async (to) => {
      const { own } = now;
      if (!own?.kept || hosting === 'busy') return false;
      const before = own.profile;
      const atHome = homeOwn();
      const about = pageOf(own);
      const old = before && addressOf(own, before.where);
      if (home && to !== 'account') {
        // This Mac gives its profile up only for a node that answers.
        if (to === 'node' && 'problem' in (await checkNode(node()))) return false;
        if (atHome) await home.remove();
        if (!(await home.create(about, to === 'node'))) return false;
        hosting = undefined;
        asked = undefined;
        draft = undefined;
        await setThis((all) => without(all, 'profile', 'hidden', 'fresh'));
      } else {
        if (to === 'mac' || !(await ask('move', to, about))) return false;
        if (home && atHome) await home.remove();
        await setThis((all) => without(all, 'hidden'));
      }
      // Only the newest one counts, so it doesn't matter if this one can't be reached.
      if (old && before.where !== to) void away(old, own.privateKey, 'delete', about).catch(() => {});
      return true;
    },
    unpublish: async () => {
      if (home && homeOwn()) {
        if (!(await home.remove())) return false;
      } else if (!(await ask('delete'))) return false;
      return setThis((at) => ({ ...at, hidden: true }));
    },
    saveEarlier: (key) => saveFile(now.earlier.find((e) => e.key === key)),
    dropEarlier: (key) => set((at) => ({ earlier: at.earlier.filter((e) => e.key !== key) })),
  };

  return {
    view: () => {
      const { own, earlier, host } = now;
      const service = host || hostOf(standard || STANDARD);
      const others = earlier.map(({ key, name }) => ({ key, name }));
      if (!own) return { me: null, earlier: others, service };
      const { key, name, kept, backedUp, unnamed, fresh, account, pending, profile } = own;
      const shown = homeOwn() ?? profile;
      const step = kept ? undefined : pending?.code ? ('code' as const) : fresh ? undefined : ('file' as const);
      const { service: { host: at = '', settings = '' } = {}, email = '' } = account ?? pending ?? {};
      return {
        me: {
          key,
          name,
          kept,
          backedUp,
          ...(step && { step }),
          ...(unnamed && { unnamed }),
          ...((account || step === 'code') && { account: { email, host: at, ...(settings && { settings }) } }),
          ...(shown && { profile: shown }),
          ...(hosting && { hosting }),
          ...(hosting === 'full' && { full }),
          ...((hosting === 'failed' || hosting === 'refused') && moving && { moving }),
        },
        earlier: others,
        service,
      };
    },
    load: (text) => {
      now = read(text);
      changed();
    },
    writer: () => (now.own?.kept ? { name: now.own.name, key: now.own.key, privateKey: now.own.privateKey } : undefined),
    actions,
  };
}
