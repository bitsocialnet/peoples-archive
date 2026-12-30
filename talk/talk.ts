// The communities where a reader reads and writes in the Forum and on archive items:
// those of their Sources, and those they joined directly. Both apps hold one of these.
//
// A community only learns that somebody reads it. The app loads its newest posts
// and picks out item-linked messages locally, so it never leaks which item is open.
import type { Asking, Community, Step } from '../indexers/network.ts';
import type { Asked, Draft, Message, RoomInfo, Said } from '../src/bridge.ts';
import { bookAt, linkOf } from './about.ts';
import type { Writer } from './key.ts';
import { MAX_TEXT } from './messages.ts';

type Room = { key: string; title: string };
type Heard = {
  title: string;
  description?: string;
  flairs?: string[];
  requireFlair?: boolean;
  notes: string[];
  rules: string[];
  at: number;
  messages: Message[];
  topics?: Message[];
};
// What the reader voted for, by the post's address. `by` is their key, and `before` how many votes there were.
type Vote = { by: string; on: boolean; at: number; before: number };
type Saved = { rooms: Room[]; heard: Record<string, Heard>; mine: Message[]; votes: Record<string, Vote> };
type Env = {
  // The communities that the reader's sources come from.
  listed: () => Room[];
  me: () => Writer | undefined;
  // The Bitsocial connection stays open for as long as the work takes.
  use: <T>(work: (network: Asking) => Promise<T>) => Promise<T>;
  save: (saved: string) => void | Promise<void>;
  changed: () => void;
};
type Sending = { tell: (said: Said) => void; answered?: (answers?: string[]) => void };
const MAX_ROOMS = 24;
const MAX_MINE = 200;
const MAX_VOTES = 2000;
// A community publishes what it accepted within about a minute.
const SETTLED = 120;
// And its copy of the count can be older than that where the reader gets it from.
const COUNTED = 600;
// Some communities check people on a page of their own, which needs to know who is asking.
const forWhom = ({ type, text }: Asked, { key }: Writer): Asked => ({ type, text: type.startsWith('url/') ? text.replaceAll('{userAddress}', key) : text });
const nothing = (): Saved => ({ rooms: [], heard: {}, mine: [], votes: {} });

function cleanHttpsLink(raw?: string): string | undefined {
  const trimmed = (raw ?? '').trim().slice(0, 500);
  if (!trimmed || !URL.canParse(trimmed)) return undefined;
  const parsed = new URL(trimmed);
  return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? trimmed : undefined;
}

export class Talk {
  private saved = nothing();
  private sending: Sending | undefined;
  // Communities that were looked at. Only these can be added.
  private readonly seen = new Map<string, Heard>();
  // Posts that the reader took back since the app was opened. A node can still answer with an older copy.
  readonly takenBack = new Set<string>();
  private readonly env: Env;
  constructor(env: Env) {
    this.env = env;
  }

  load(saved?: string): void {
    try {
      if (saved) this.saved = { ...nothing(), ...(JSON.parse(saved) as Saved) };
    } catch {}
  }
  // What is saved.
  get text(): string {
    return JSON.stringify(this.saved);
  }
  private commit(change: Partial<Saved>): void {
    this.saved = { ...this.saved, ...change };
    void Promise.resolve(this.env.save(this.text)).catch(() => {});
    this.env.changed();
  }
  private get rooms(): (Room & { listed: boolean })[] {
    const listed = new Map(this.env.listed().map((room) => [room.key, { ...room, listed: true }]));
    return [...listed.values(), ...this.saved.rooms.filter((room) => !listed.has(room.key)).map((room) => ({ ...room, listed: false }))];
  }
  private known(key: string): Heard | undefined {
    return this.saved.heard[key] ?? this.seen.get(key);
  }

  view(): { rooms: RoomInfo[]; talk: Message[]; topics: Message[] } {
    const { mine } = this.saved;
    const rooms = this.rooms.map(({ key, title, listed }): RoomInfo => {
      const { title: now = title, description = '', flairs = [], requireFlair = false, notes = [], rules = [], at = 0 } = this.known(key) ?? {};
      return {
        key,
        title: now,
        ...(description && { description }),
        ...(flairs.length && { flairs }),
        ...(requireFlair && { requireFlair }),
        listed,
        notes,
        rules,
        at,
      };
    });
    const talk = new Map<string, Message>();
    const topics = new Map<string, Message>();
    for (const { key } of rooms) {
      const heard = this.known(key);
      for (const m of heard?.messages ?? []) talk.set(m.cid, m);
      for (const t of heard?.topics ?? heard?.messages ?? []) topics.set(t.cid, t);
    }
    for (const own of mine) {
      if (!rooms.some((room) => room.key === own.community)) continue;
      // Once the community shows it, its copy counts.
      if (own.about.length) talk.set(own.cid, { ...(talk.get(own.cid) ?? own), mine: true });
      topics.set(own.cid, { ...(topics.get(own.cid) ?? own), mine: true });
    }
    return {
      rooms,
      talk: [...talk.values()].sort((a, b) => a.timestamp - b.timestamp),
      topics: [...topics.values()].sort((a, b) => a.timestamp - b.timestamp),
    };
  }

  // Every time the app reads a community, for whatever reason, its messages and forum topics come along.
  hear({ key, title, description, flairs, requireFlair, messages, topics, writing, fit }: Community): void {
    const notes = [...(fit.kind === 'other' ? [fit.why] : []), ...writing];
    const allTopics = topics ?? messages;
    const heard: Heard = {
      title,
      ...(description && { description }),
      ...(flairs?.length && { flairs }),
      ...(requireFlair && { requireFlair }),
      notes,
      rules: fit.rules,
      at: Math.floor(Date.now() / 1000),
      messages,
      topics: allTopics,
    };
    this.seen.set(key, heard);
    if (!this.rooms.some((room) => room.key === key)) return;
    this.commit({ heard: { ...this.saved.heard, [key]: heard } });
    void this.settle(key, messages, allTopics);
  }
  // Something the reader wrote that the community doesn't show may be far down, or gone. Ask about that one.
  private async settle(community: string, messages: readonly Message[], topics: readonly Message[]): Promise<void> {
    const old = Date.now() / 1000 - SETTLED;
    for (const { cid, timestamp, community: at } of this.saved.mine) {
      if (at !== community || timestamp > old || messages.some((m) => m.cid === cid) || topics.some((m) => m.cid === cid)) continue;
      const standing = await this.env.use((network) => network.standing(cid)).catch(() => undefined);
      if (standing === 'removed') this.commit({ mine: this.saved.mine.filter((m) => m.cid !== cid) });
      else if (standing === 'posted') this.commit({ mine: this.saved.mine.map((m) => (m.cid === cid ? { ...m, waiting: undefined } : m)) });
    }
  }
  // Read the communities again, except those that somebody just did.
  async check(except: ReadonlySet<string> = new Set()): Promise<void> {
    await Promise.all(this.rooms.flatMap(({ key }) => (except.has(key) ? [] : this.read(key))));
  }
  private async read(key: string): Promise<void> {
    const community = await this.env.use((network) => network.community(key)).catch(() => undefined);
    if (community) this.hear(community);
  }
  get isUsed(): boolean {
    return this.saved.rooms.length > 0;
  }

  join(key: string): boolean {
    const seen = this.seen.get(key);
    if (!seen || this.rooms.some((room) => room.key === key) || this.rooms.length >= MAX_ROOMS) return false;
    this.commit({ rooms: [...this.saved.rooms, { key, title: seen.title }], heard: { ...this.saved.heard, [key]: seen } });
    return true;
  }
  leave(key: string): boolean {
    const rooms = this.saved.rooms.filter((room) => room.key !== key);
    if (rooms.length === this.saved.rooms.length) return false;
    const { [key]: _, ...heard } = this.saved.heard;
    this.commit({ rooms, heard });
    return true;
  }

  // A community may ask something before it takes a message. Then this answers with the question,
  // and goes on once the reader has replied to it, or given up.
  private send(by: Writer, first: (network: Asking) => Promise<Step>, done: (step: Extract<Step, { cid: string }>) => void): Promise<Said> {
    if (this.sending) return Promise.resolve({ reason: 'busy' });
    const sending: Sending = { tell: () => {} };
    this.sending = sending;
    const all = async (network: Asking): Promise<Said> => {
      let step = await first(network);
      while ('asked' in step) {
        const answered = new Promise<string[] | undefined>((resolve) => (sending.answered = resolve));
        sending.tell({ asked: step.asked.map((asked) => forWhom(asked, by)) });
        const answers = await answered;
        sending.answered = undefined;
        if (!answers) {
          await network.giveUp();
          return { reason: 'stopped' };
        }
        step = await network.answer(answers);
      }
      if ('cid' in step) done(step);
      return step;
    };
    return new Promise((resolve) => {
      sending.tell = resolve;
      void this.env
        .use(all)
        .catch((error: unknown): Said => ({ reason: error instanceof Error ? error.message : 'worker' }))
        .then((said) => {
          this.sending = undefined;
          sending.tell(said);
        });
    });
  }
  say(draft: Draft): Promise<Said> {
    const { community, parent } = draft;
    const about = (draft.about ?? '').trim();
    const title = draft.title.trim().slice(0, 300);
    const text = draft.text.trim().slice(0, MAX_TEXT);
    const flair = (draft.flair ?? '').trim().slice(0, 40);
    const by = this.env.me();
    const room = this.rooms.find(({ key }) => key === community);
    const current = this.view();
    const under = parent ? [...current.topics, ...current.talk].find((m) => m.cid === parent && m.community === community) : undefined;
    if (!by || !room || !text || (parent && !under)) return Promise.resolve({ reason: 'format' });

    const flairs = !under && flair ? [{ text: flair }] : undefined;
    let post: { title?: string; text: string; link?: string; flairs?: { text: string }[]; parent?: string; thread?: string };
    let aboutList: string[];
    let attachedLink: string | undefined;

    if (about) {
      const link = linkOf(about);
      if (bookAt(link) !== about) return Promise.resolve({ reason: 'format' });
      aboutList = [about];
      post = under
        ? { text, parent: under.cid, thread: under.thread }
        : link.startsWith('https:')
          ? { title: draft.title.slice(0, 300), text, link, ...(flairs && { flairs }) }
          : { title: draft.title.slice(0, 300), text: `${text}\n\n${link}`, ...(flairs && { flairs }) };
      if (!under && link.startsWith('https:')) attachedLink = link;
    } else if (under) {
      aboutList = under.about;
      post = { text, parent: under.cid, thread: under.thread };
    } else {
      if (!title) return Promise.resolve({ reason: 'format' });
      const rawLink = (draft.link ?? '').trim();
      const safeLink = cleanHttpsLink(rawLink);
      if (rawLink && !safeLink) return Promise.resolve({ reason: 'format' });
      aboutList = [];
      attachedLink = safeLink;
      post = { title, text, ...(safeLink && { link: safeLink }), ...(flairs && { flairs }) };
    }

    return this.send(
      by,
      (network) => network.say(community, post, by),
      ({ cid, author, timestamp, waiting }) => {
        const message: Message = {
          cid,
          thread: under?.thread ?? cid,
          ...(under && under.cid !== under.thread && { parent: under.cid }),
          community,
          about: aboutList,
          author,
          alias: by.name,
          title: under?.title ?? (about ? draft.title : title),
          text,
          ...(!under && flair && { flair }),
          ...(attachedLink && { link: attachedLink }),
          timestamp,
          waiting: waiting ? 'approval' : 'community',
        };
        this.commit({ mine: [...this.saved.mine, message].slice(-MAX_MINE) });
        // By then it is there for everybody, or a moderator has it.
        const timer = setTimeout(() => void this.read(community), SETTLED * 1000);
        if (typeof timer === 'object') timer.unref();
      },
    );
  }
  takeBack(cid: string): Promise<Said> {
    const by = this.env.me();
    const current = this.view();
    const message = current.topics.find((m) => m.cid === cid) ?? current.talk.find((m) => m.cid === cid);
    if (!by || !message) return Promise.resolve({ reason: 'format' });
    const { community } = message;
    return this.send(
      by,
      (network) => network.takeBack(community, cid, by),
      () => {
        this.takenBack.add(cid);
        const heard = this.saved.heard[community];
        this.commit({
          mine: this.saved.mine.filter((m) => m.cid !== cid),
          ...(heard && {
            heard: {
              ...this.saved.heard,
              [community]: {
                ...heard,
                messages: heard.messages.filter((m) => m.cid !== cid),
                ...(heard.topics && { topics: heard.topics.filter((m) => m.cid !== cid) }),
              },
            },
          }),
        });
      },
    );
  }
  // Whether the reader voted for a post, and how many did. A new vote counts before the community has counted it.
  votesFor(cid: string, counted: number, now = Date.now() / 1000): { voted: boolean; votes: number } {
    const vote = this.saved.votes[cid];
    if (!vote || vote.by !== this.env.me()?.key) return { voted: false, votes: counted };
    if (now - vote.at > COUNTED) return { voted: vote.on, votes: counted };
    return { voted: vote.on, votes: vote.on ? Math.max(counted, vote.before + 1) : Math.min(counted, Math.max(0, vote.before - 1)) };
  }
  vote(community: string, cid: string, on: boolean, before: number): Promise<Said> {
    const by = this.env.me();
    if (!by) return Promise.resolve({ reason: 'format' });
    return this.send(
      by,
      (network) => network.vote(community, cid, on, by),
      () => {
        const { [cid]: _, ...others } = this.saved.votes;
        const vote: Vote = { by: by.key, on, at: Math.floor(Date.now() / 1000), before };
        this.commit({ votes: Object.fromEntries([...Object.entries(others), [cid, vote] as const].slice(-MAX_VOTES)) });
      },
    );
  }
  // Publish an arbitrary signed post (used for source announcements, takeovers, and listing reports)
  // through the same challenge/answer pipeline as messages.
  // With `instead`, it takes the place of what that post of the reader's said before.
  publishRaw(community: string, post: { title: string; text: string }, onDone?: (step: Extract<Step, { cid: string }>) => void, instead?: string): Promise<Said> {
    const by = this.env.me();
    if (!by || !community.trim() || !post.text.trim()) return Promise.resolve({ reason: 'format' });
    return this.send(
      by,
      (network) => (instead ? network.revise(community, instead, post.text, by) : network.say(community, { title: post.title.slice(0, 300), text: post.text }, by)),
      (step) => onDone?.(step),
    );
  }
  // The reader's own profile takes notes like a community does, but never asks its owner anything.
  private async toOwn(step: Promise<Said>): Promise<string | undefined> {
    const said = await step;
    if ('asked' in said) this.giveUp();
    return 'cid' in said ? said.cid : undefined;
  }
  note = (key: string, text: string): Promise<string | undefined> => this.toOwn(this.publishRaw(key, { title: '', text }));
  async eraseNote(key: string, cid: string): Promise<boolean> {
    const by = this.env.me();
    if (!by) return false;
    const taken = this.send(
      by,
      (network) => network.takeBack(key, cid, by),
      () => {},
    );
    return !!(await this.toOwn(taken));
  }
  answer(answers: string[]): Promise<Said> {
    const { sending } = this;
    if (!sending?.answered) return Promise.resolve({ reason: 'stopped' });
    return new Promise((resolve) => {
      sending.tell = resolve;
      sending.answered?.(answers);
    });
  }
  giveUp(): boolean {
    this.sending?.answered?.();
    return true;
  }
}
