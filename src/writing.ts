// What the reader is writing, and the steps between a finished message and the
// community that takes it.
import { create } from 'zustand';
import type { Draft, Said } from './bridge.ts';
import { app, bridge, commit } from './store.ts';

// By book, or by the message that a reply is for. Drafts last until the app is closed.
type Writing = { drafts: Record<string, string>; room: string; sending: string; problem?: { key: string; text: string } };
export const useWriting = create<Writing>(() => ({ drafts: {}, room: '', sending: '' }));
export const draftKey = ({ about, parent }: Pick<Draft, 'about' | 'parent'>): string => parent ?? about;
export const write = (key: string, text: string): void => useWriting.setState(({ drafts }) => ({ drafts: { ...drafts, [key]: text }, problem: undefined }));

const reasons: Record<string, string> = {
  busy: 'Another message is still on its way. Try again when it’s done.',
  timeout: 'The community didn’t answer in time. Look again in a few minutes before you post twice, because it may still have arrived.',
};
const wentWrong = (said: { refused: string } | { reason: string }) =>
  'refused' in said
    ? `The community didn’t take it${said.refused ? `: “${said.refused}”` : '.'}`
    : (reasons[said.reason] ?? 'It wasn’t sent. Check your internet connection and try again.');

async function follow(key: string, work: () => Promise<Said>): Promise<void> {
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
  else useWriting.setState({ sending: '', problem: 'reason' in said && said.reason === 'stopped' ? undefined : { key, text: wentWrong(said) } });
}

// The first message waits until its writer has a name, and the file with their key.
export async function send(draft: Draft): Promise<void> {
  const { library } = app();
  if (!library?.me?.kept) commit({ dialog: { kind: 'me', draft } });
  else await follow(draftKey(draft), () => bridge.say(draft));
}
export const takeBack = (cid: string): Promise<void> => follow(cid, () => bridge.takeBack(cid));
export const reply = (answers: string[]): Promise<void> => follow(useWriting.getState().sending, () => bridge.answer(answers));
// Run any community publish action (continuing/publishing an indexer list or reporting a listing)
// through the same challenge/answer dialog flow as messages.
export async function runSigned<T extends Said>(key: string, work: () => Promise<T>): Promise<T> {
  useWriting.setState({ sending: key, problem: undefined });
  const said = await work().catch((): T => ({ reason: 'worker' }) as T);
  if ('asked' in said) {
    commit({ dialog: { kind: 'asked', asked: said.asked } });
    return said;
  }
  useWriting.setState({ sending: '' });
  return said;
}
// Closing the question means the message is not sent. It stays in its box.
export function giveUp(): void {
  if (!useWriting.getState().sending) return;
  useWriting.setState({ sending: '' });
  void bridge.giveUp();
}
