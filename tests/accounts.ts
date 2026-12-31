// A stand-in for an account service (BSIP-26), for tests. It keeps accounts in memory, checks every
// signature like a real one, and never sees a password. `node` is where it runs profiles.
import { createPublicKey, randomBytes, verify } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { forgeAccountMessage } from '@bitsocial/account-client';

type Account = { email: string; authSecret: string; encryptedKey: unknown; publicKey: string; tokens: Set<string>; code?: string; mfa?: string };
type Answer = { status: number; body: object };
type Options = {
  // Its web address, without a slash at the end.
  origin: string;
  node?: string;
  // Sends a code by email before a sign-up counts.
  byEmail?: boolean;
  // Gives every account this token, for a node that knows only one.
  token?: string;
};
const refuse = (error: string, status = 400): Answer => ({ status, body: { error } });
const isSigned = (publicKey: string, message: string, signature: string) =>
  verify(
    null,
    Buffer.from(message),
    createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(publicKey, 'base64')]), format: 'der', type: 'spki' }),
    Buffer.from(signature, 'base64'),
  );

export const CODE = '204060';
export class AccountService {
  readonly accounts = new Map<string, Account>();
  // Everything that arrived, to look for what never should.
  readonly heard: string[] = [];
  // Works, but the answer to the next request never arrives.
  isLosing = false;
  // Refuses the next sign-ups with this.
  refusal?: Answer;
  private readonly challenges = new Set<string>();
  readonly #options: Options;
  constructor(options: Options) {
    this.#options = options;
  }
  private token(account: Account): Answer {
    const token = this.#options.token ?? randomBytes(24).toString('base64url');
    account.tokens.add(token);
    return { status: 200, body: { token, encryptedKey: account.encryptedKey } };
  }
  private signUp({ email, authSecret, encryptedKey, keyProof }: Record<string, never>): Answer {
    const { publicKey, challenge, signature } = keyProof as Record<string, string>;
    if (!this.challenges.delete(challenge)) return refuse('invalid_challenge');
    if (!isSigned(publicKey, forgeAccountMessage('signup', this.#options.origin + '/account', challenge), signature)) return refuse('invalid_signature');
    if (this.accounts.has(email)) return refuse('email_taken');
    if ([...this.accounts.values()].some((a) => a.publicKey === publicKey)) return refuse('key_taken');
    const account: Account = { email, authSecret, encryptedKey, publicKey, tokens: new Set(), ...(this.#options.byEmail && { code: CODE }) };
    this.accounts.set(email, account);
    return account.code ? { status: 202, body: { verification: 'email' } } : this.token(account);
  }
  answer(method: string, path: string, body: string, bearer = ''): Answer {
    this.heard.push(path + ' ' + body);
    const { origin, node } = this.#options;
    if (method === 'GET' && path === '/.well-known/bitsocial-account')
      return { status: 200, body: { v: 1, api: origin + '/account', settings: origin + '/settings', ...(node && { node }) } };
    if (method !== 'POST') return refuse('invalid_request', 404);
    if (path === '/account/logout') {
      const isKnown = [...this.accounts.values()].some((a) => a.tokens.delete(bearer.replace('Bearer ', '')));
      return isKnown ? { status: 200, body: {} } : refuse('invalid_login', 401);
    }
    const given = JSON.parse(body) as Record<string, never>;
    if (path === '/account/challenge') {
      const challenge = randomBytes(16).toString('hex');
      this.challenges.add(challenge);
      return { status: 200, body: { challenge, expiresAt: Date.now() + 60_000 } };
    }
    if (path === '/account/signup') return this.refusal ?? this.signUp(given);
    const account = this.accounts.get(given.email);
    if (!account || account.authSecret !== given.authSecret) return refuse('invalid_login', 401);
    if (path === '/account/verify') {
      if (given.code !== account.code || Buffer.from(given.expectedPublicKey, 'base64').compare(Buffer.from(account.publicKey, 'base64'))) return refuse('invalid_code');
      delete account.code;
      return this.token(account);
    }
    if (path !== '/account/login') return refuse('invalid_request', 404);
    if (account.code) return refuse('email_unverified', 403);
    if (account.mfa && !given.mfaCode) return refuse('mfa_required', 401);
    return account.mfa && given.mfaCode !== account.mfa ? refuse('invalid_mfa', 401) : this.token(account);
  }
}

// The same behind a real address on this computer, which is the only kind that may be without encryption.
export async function accountServer(options: Omit<Options, 'origin'> = {}): Promise<{ service: AccountService; host: string; off: () => void }> {
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (part: Buffer) => (body += part.toString()));
    request.on('end', () => {
      const { status, body: answer } = service.answer(request.method ?? '', request.url ?? '', body, request.headers.authorization);
      if (service.isLosing && request.url === '/account/signup') return response.destroy();
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
    });
  });
  await new Promise<void>((resolve) => void server.listen(0, '127.0.0.1', resolve));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  const service = new AccountService({ ...options, origin: 'http://' + host });
  return { service, host, off: () => void server.close() };
}
