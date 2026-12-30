// What the reader is writing, and the steps between a finished message and the
// community that takes it.
import { create } from 'zustand';
import type { Draft, Said } from './bridge.ts';
import { trackPostingFailure } from './lib/analytics/index.ts';
import { app, bridge, commit, dismiss } from './store.ts';

// By book, or by the message that a reply is for. Drafts last until the app is closed.
type Writing = { drafts: Record<string, string>; room: string; sending: string; problem?: { key: string; text: string } };
export const useWriting = create<Writing>(() => ({ drafts: {}, room: '', sending: '' }));
export const draftKey = ({ community, about, parent }: Pick<Draft, 'about' | 'parent'> & { community?: string }): string =>
  parent ?? (about || `topic:${community ?? ''}`);
export const write = (key: string, text: string): void => useWriting.setState(({ drafts }) => ({ drafts: { ...drafts, [key]: text }, problem: undefined }));

const reasons: Record<string, string> = {
  busy: 'Another message is still on its way. Try again when it’s done.',
  timeout: 'The community didn’t answer in time. Look again in a few minutes before you post twice, because it may still have arrived.',
};
const wentWrong = (said: { refused: string } | { reason: string }) =>
  'refused' in said
    ? `The community didn’t take it${said.refused ? `: “${said.refused}”` : '.'}`
    : (reasons[said.reason] ?? 'It wasn’t sent. Check your internet connection and try again.');

type SendingContext = { surface: 'forum' | 'book' | 'share' | 'report'; kind: 'topic' | 'reply' | 'source' | 'report' | 'vote' };
let activeContext: SendingContext = { surface: 'forum', kind: 'topic' };

async function follow(key: string, work: () => Promise<Said>, context: SendingContext = activeContext): Promise<void> {
  activeContext = context;
  useWriting.setState({ sending: key, problem: undefined });
  const said = await work().catch((): Said => ({ reason: 'worker' }));
  if (useWriting.getState().sending !== key) return;
  if ('asked' in said) {
    commit({ dialog: { kind: 'asked', asked: said.asked } });
    return;
  }
  const { dialog } = app();
  if (dialog?.kind === 'asked' || dialog?.kind === 'take-back') commit({ dialog: null });
  const { [key]: _, ...others } = useWriting.getState().drafts;
  if ('cid' in said) useWriting.setState({ sending: '', drafts: others });
  else {
    const stopped = 'reason' in said && said.reason === 'stopped';
    if (!stopped) {
      const event = 'refused' in said ? 'post_challenge_failed' : 'post_publish_failed';
      const reason = 'refused' in said ? 'refused' : said.reason || 'unknown';
      trackPostingFailure(event, { ...context, reason });
    }
    useWriting.setState({ sending: '', problem: stopped ? undefined : { key, text: wentWrong(said) } });
  }
}

// The first message waits until its writer has a name, and the file with their key.
export async function send(draft: Draft): Promise<void> {
  const { library, route } = app();
  const context: SendingContext = {
    surface: route === 'forum' ? 'forum' : 'book',
    kind: draft.parent ? 'reply' : 'topic',
  };
  if (!library?.me?.kept) commit({ dialog: { kind: 'me', draft } });
  else await follow(draftKey(draft), () => bridge.say(draft), context);
}
export const takeBack = (cid: string): Promise<void> => follow(cid, () => bridge.takeBack(cid), { surface: app().route === 'forum' ? 'forum' : 'book', kind: 'reply' });
export const voteKey = (cid: string): string => 'vote:' + cid;
// Votes are signed too, so they need a name first.
export async function vote(cid: string, on: boolean): Promise<void> {
  if (!app().library?.me?.kept) commit({ dialog: { kind: 'me' } });
  else await follow(voteKey(cid), () => bridge.vote(cid, on), { surface: 'share', kind: 'vote' });
}
export const reply = (answers: string[]): Promise<void> => follow(useWriting.getState().sending, () => bridge.answer(answers), activeContext);
// Run any community publish action (continuing/publishing an indexer list or reporting a listing)
// through the same challenge/answer dialog flow as messages.
export async function runSigned<T extends Said>(key: string, work: () => Promise<T>): Promise<T> {
  const context: SendingContext = key.startsWith('report:') ? { surface: 'report', kind: 'report' } : { surface: 'share', kind: 'source' };
  activeContext = context;
  useWriting.setState({ sending: key, problem: undefined });
  const said = await work().catch((): T => ({ reason: 'worker' }) as T);
  if ('asked' in said) {
    commit({ dialog: { kind: 'asked', asked: said.asked } });
    return said;
  }
  if ('refused' in said) trackPostingFailure('post_challenge_failed', { ...context, reason: 'refused' });
  else if ('reason' in said && said.reason !== 'stopped') trackPostingFailure('post_publish_failed', { ...context, reason: said.reason || 'unknown' });
  useWriting.setState({ sending: '' });
  return said;
}
// Closing the question means the message is not sent. It stays in its box.
function giveUp(): void {
  if (!useWriting.getState().sending) return;
  trackPostingFailure('post_cancelled', { ...activeContext, reason: 'cancelled' });
  useWriting.setState({ sending: '' });
  void bridge.giveUp();
}
export function closeDialog(): void {
  if (app().dialog?.kind === 'asked') giveUp();
  dismiss();
}
