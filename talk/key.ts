// The key that somebody writes with, and the file they keep it in. The web app
// and the Mac app read and write the same file, so a name can move between them.
import { fromHex } from '../catalogue/format.ts';
import { fromBase64, toBase64 } from '../indexers/post.ts';

// `key` is the public one, which is also the address of a profile.
export type Writer = { name: string; key: string; privateKey: string };

// The public key as Bitsocial writes it: 38 bytes, of which the first six say what the rest is.
const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function addressOf(publicKey: Uint8Array): string {
  let number = 0n;
  for (const byte of [...fromHex('002408011220'), ...publicKey]) number = number * 256n + BigInt(byte);
  let name = '';
  for (; number; number /= 58n) name = alphabet[Number(number % 58n)] + name;
  return '1' + name;
}
export const isPrivateKey = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(v);
// A key needs no network and no account.
export const newPrivateKey = (): string => toBase64(crypto.getRandomValues(new Uint8Array(32)));
export async function publicKeyOf(privateKey: string): Promise<string> {
  const { ed25519 } = await import('@noble/curves/ed25519.js');
  return addressOf(ed25519.getPublicKey(fromBase64(privateKey)));
}

// A small text file, for a person to keep.
export const keyFile = ({ name, key, privateKey }: Writer): { name: string; text: string } => ({
  name: `${name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'My'} key.txt`,
  text: [
    'The key to a name on People’s Archive',
    '',
    'Name: ' + name,
    'Address: ' + key,
    'Key: ' + privateKey,
    '',
    'Anyone who has this key can write as you, and nobody can give you a new one.',
    'Keep it where you keep your passwords. To use it in another browser or in the',
    'Mac app, open Profile there, then “Log in”, then “Use a key you saved”.',
    '',
  ].join('\n'),
});
export function readKeyFile(text: string): { name: string; privateKey: string } | undefined {
  const line = (label: string) => new RegExp(`^${label}: (.+?)\\s*$`, 'm').exec(text)?.[1] ?? '';
  const privateKey = line('Key');
  return isPrivateKey(privateKey) ? { name: line('Name'), privateKey } : undefined;
}
