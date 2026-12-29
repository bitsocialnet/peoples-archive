// Signing up and logging in. One account works in every Bitsocial app. Whoever wants none
// makes a key here instead, and keeps the file with it.
import { useRef, useState } from 'react';
import type { ReactNode, SyntheticEvent } from 'react';
import { MAX_NAME } from '../../profiles/profile.ts';
import type { Draft, Earlier, Me, Told } from '../bridge.ts';
import type { Library } from '../lib/library.ts';
import { checkPerson } from '../lib/person-check.ts';
import { app, bridge, commit, finish as finishForm, useApp } from '../store.ts';
import type { AccountStep } from '../store.ts';
import { send } from '../writing.ts';
import { Act } from './act.tsx';
import { Icon } from './graphics.tsx';
import { Failure, useWork } from './people.tsx';
import { Fact } from './sources.tsx';

type Shown = AccountStep | 'file' | 'code';
// What is left of an earlier try comes first.
const stepOf = (step: AccountStep | undefined, me: Me | null): Shown => step ?? me?.step ?? 'join';
const titles: Record<Shown, string> = {
  join: 'Sign up',
  login: 'Log in',
  second: 'Enter your login code',
  key: 'Continue without email',
  file: 'Keep your key safe',
  code: 'Check your email',
  other: 'You have another key here',
  saved: 'Save your key',
};
export const accountTitle = (step: AccountStep | undefined, me: Me | null): string => titles[stepOf(step, me)];

const place = (mac: boolean) => (mac ? 'on this Mac' : 'in this browser');
const wentWrong = (problem: string, host: string, mac: boolean): string => {
  const known: Record<string, string> = {
    name: 'Type a name first.',
    invalid_email: 'That isn’t an email address.',
    invalid_password: 'The password needs at least 8 characters.',
    email_taken: 'That email already has an account. Log in instead.',
    key_taken: 'Your key already has an account. Log in instead.',
    invalid_login: 'That email and password don’t go together.',
    no_account: 'There is no account with that email.',
    unlock_failed: 'That password doesn’t open your key.',
    invalid_code: 'That code isn’t right, or it is too old.',
    invalid_mfa: 'That code isn’t right, or it is too old.',
    antispam_failed: 'The check that you are a person didn’t work. Try again, or turn off anything that blocks Cloudflare.',
    unsupported_antispam: `${host} asks for a check that this app doesn’t know.`,
    check_elsewhere: `${host} checks that you are a person, which only works in a browser. Sign up in the web app, then log in here.`,
    account_disabled: `${host} has closed this account. With the key you saved, you can still write here.`,
    rate_limited: 'Too many tries. Wait a few minutes.',
    connection_restricted: `${host} doesn’t take sign-ups from this connection. A VPN can cause that.`,
    address_limit: `${host} doesn’t take more sign-ups from this connection.`,
    invalid_service: `${host} isn’t an account service.`,
    not_saved: `Your key couldn’t be saved ${place(mac)}, so no account was made.${mac ? '' : ' The browser may be out of space, or this may be a private window.'}`,
    key_changed: 'Your key changed in another window. Try again.',
    hosted_here: 'This Mac has the profile of the key you use now. Move that profile first, or delete it, on your profile page.',
    insecure_page: 'This page isn’t encrypted, so an account can’t work here. Open the app at an address that starts with https.',
  };
  return known[problem] ?? `${host} didn’t answer as expected. Try again later, or continue without email.`;
};
const Problem = ({ children }: { children: ReactNode }) =>
  children && (
    <p className='error' role='alert'>
      {children}
    </p>
  );
const Field = ({ label, hint, ...input }: { label: string; hint?: ReactNode } & React.ComponentProps<'input'>) => (
  <label className='field'>
    {label}
    <input required autoCapitalize='none' spellCheck={false} maxLength={200} {...input} />
    {hint && <small>{hint}</small>}
  </label>
);
const NameField = ({ name }: { name?: string }) => (
  <Field label='Name' hint='Others see this next to what you write.' name='name' pattern='.*\S.*' maxLength={MAX_NAME} autoComplete='off' defaultValue={name} />
);
const Code = ({ label = 'Code' }: { label?: string }) => <Field label={label} name='code' autoComplete='one-time-code' maxLength={40} />;

const Seen = () => (
  <details className='technical'>
    <summary>What others can see</summary>
    <dl className='before'>
      <Fact label='Your words stay public'>
        Your name, what you write and when. Other people keep copies, so deleting something doesn’t take it back from everyone. Anyone can see which messages are by the
        same person.
      </Fact>
      <Fact label='Your internet address'>The servers and computers that carry your message see your IP address, which shows roughly where you are.</Fact>
      <Fact label='How to show less'>Pick a name you don’t use elsewhere, and turn on a VPN before you post.</Fact>
    </dl>
  </details>
);
function Service({ host, onChange }: { host: string; onChange: (host: string) => void }) {
  return (
    <details className='technical'>
      <summary>Account service: {host || 'none'}</summary>
      <p className='hint'>
        It keeps your email, your profile, and your key locked with your password. It never gets the password itself. Anyone can run one, so choose one you trust. With a
        copy of your key, you can always leave it.
      </p>
      <label className='field'>
        Address
        <input value={host} spellCheck={false} autoCapitalize='none' autoComplete='off' maxLength={200} onChange={({ target }) => onChange(target.value.trim())} />
      </label>
    </details>
  );
}

function UseSavedKey({ onDone }: { onDone: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState(false);
  const open = async (file?: File) => {
    if (!file) return;
    const done = await bridge.me.restore(await file.slice(0, 10_000).text()).catch(() => false);
    setFailed(!done);
    if (done) onDone();
  };
  return (
    <>
      <button type='button' className='link' onClick={() => field.current?.click()}>
        Use a key you saved
      </button>
      <input
        ref={field}
        type='file'
        accept='.txt,text/plain'
        hidden
        aria-label='The file with your key'
        onChange={({ target }) => {
          void open(target.files?.[0]);
          target.value = '';
        }}
      />
      {failed && <Problem>That file has no key in it. It is called something like “Your name key.txt”.</Problem>}
    </>
  );
}

// What a form asks for, once somebody has filled it in.
type Work = (value: (name: string) => string) => Promise<Told | { replaces: true } | boolean>;
export function Account({ library: { me, service }, draft, step }: { library: Library; draft?: Draft; step?: AccountStep }) {
  const mac = useApp((s) => s.mac);
  const [host, setHost] = useState(service);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // Kept until the dialog closes, so that a code doesn't need them again.
  const [login, setLogin] = useState({ email: '', password: '' });
  const check = useRef<HTMLDivElement>(null);
  const now = stepOf(step, me);
  const at = me?.account?.host ?? host;

  const show = (next?: AccountStep) => {
    setProblem('');
    commit({ dialog: { kind: 'me', draft, ...(next && { step: next }) } });
  };
  const finish = () => {
    finishForm({ kind: 'me' });
    if (draft) void send(draft);
  };
  // One thing at a time. A step that worked decides what comes next.
  const run = async (work: () => Promise<Told | { replaces: true } | boolean>, next: () => void) => {
    setBusy(true);
    setProblem('');
    const told = await work().catch(() => false);
    setBusy(false);
    // The reader may have closed the dialog by now. It doesn't open by itself.
    const isOpen = app().dialog?.kind === 'me';
    if (told === false) return setProblem(`Your key couldn’t be saved ${place(mac)}.${mac ? '' : ' The browser may be out of space, or this may be a private window.'}`);
    if (typeof told === 'object' && 'problem' in told) {
      if (told.problem === 'email_unverified') return isOpen && show();
      if (told.problem === 'mfa_required') return isOpen && show('second');
      return setProblem(wentWrong(told.problem, at, mac));
    }
    if (!isOpen) return finishForm({ kind: 'me' });
    if (typeof told === 'object' && 'replaces' in told) return show('other');
    return next();
  };
  const submit = (event: SyntheticEvent<HTMLFormElement>, work: Work, next: () => void) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void run(() => work((name) => String(fields.get(name) ?? '')), next);
  };
  const signUp: Work = async (value) => {
    const typed = { email: value('email'), password: value('password') };
    setLogin(typed);
    const found = await bridge.me.service(host);
    if ('problem' in found) return found;
    if (found.sitekey && mac) return { problem: 'check_elsewhere' };
    let answer: string | undefined;
    if (found.sitekey && check.current)
      try {
        answer = await checkPerson(found.sitekey, check.current, app().dark);
      } catch {
        return { problem: 'antispam_failed' };
      }
    return bridge.me.signUp({ ...typed, name: value('name'), host, ...(answer && { check: answer }) });
  };
  const logIn: Work = async (value) => {
    const typed = now === 'login' ? { email: value('email'), password: value('password') } : login;
    setLogin(typed);
    return bridge.me.logIn({ ...typed, host, ...(now === 'second' && { code: value('code').trim() }) });
  };
  const button = (label: string) => (
    <button className='primary' disabled={busy}>
      {busy ? 'One moment…' : label}
    </button>
  );
  const other = (to: AccountStep, label: string) => (
    <button type='button' className='link' disabled={busy} onClick={() => show(to)}>
      {label}
    </button>
  );
  const waiting = draft && <p className='hint'>What you wrote stays as it is, and is posted when you finish.</p>;

  if (now === 'file')
    return (
      <>
        <p>
          The file “{me?.name} key.txt” holds the key to this name. If {mac ? 'this Mac breaks' : 'you clear this browser’s data'} and you don’t have that file, the name
          is gone for good. Nobody can give you a new key.
        </p>
        <p>Anyone who has the file can write as you, so keep it where you keep your passwords.</p>
        <Problem>{problem}</Problem>
        <button type='button' className='primary' disabled={busy} onClick={() => void run(bridge.me.confirm, finish)}>
          {draft ? 'I’ve saved it, post my message' : 'I’ve saved it'}
        </button>
        <div className='tools'>
          <button type='button' className='quiet' onClick={() => void bridge.me.save()}>
            <Icon name='download' />
            Save it again
          </button>
          <button type='button' className='link' disabled={busy} onClick={() => void run(bridge.me.remove, () => show('join'))}>
            Start over
          </button>
        </div>
      </>
    );
  if (now === 'code')
    return (
      <form
        onSubmit={(event) =>
          submit(
            event,
            (value) => bridge.me.verify({ password: login.password || value('password'), code: value('code') }),
            () => show('saved'),
          )
        }
      >
        <p>
          {at} sent a code to <b>{me?.account?.email}</b>.
        </p>
        <Code />
        {!login.password && <Field label='Password' name='password' type='password' autoComplete='current-password' />}
        <Problem>{problem}</Problem>
        {button('Continue')}
        <div className='tools'>
          <button type='button' className='link' disabled={busy} onClick={() => void run(bridge.me.remove, () => show('join'))}>
            Start over
          </button>
        </div>
      </form>
    );
  if (now === 'saved')
    return (
      <>
        <p>
          You’re signed up as <b>{me?.name}</b>. Nobody can reset a forgotten password. With a copy of your key you can still write under your name, and move your profile
          to a computer of your own.
        </p>
        <p>Anyone who has the file can write as you, so keep it where you keep your passwords.</p>
        <Problem>{problem}</Problem>
        <button type='button' className='primary' disabled={busy} onClick={() => void run(bridge.me.save, finish)}>
          <Icon name='download' />
          Save my key
        </button>
        <div className='tools'>
          <button type='button' className='link' onClick={finish}>
            {draft ? 'Later, post my message' : 'Later'}
          </button>
        </div>
      </>
    );
  if (now === 'other')
    return (
      <>
        <p>
          You already write as <b>{me?.name}</b> {place(mac)}, with another key than the one in your account. If you go on, you write with the key of your account. The
          other one stays on your profile page, where you can save or delete it.
        </p>
        <Problem>{problem}</Problem>
        <button type='button' className='primary' disabled={busy} onClick={() => void run(bridge.me.accept, finish)}>
          {busy ? 'One moment…' : 'Use the key of my account'}
        </button>
        <div className='tools'>
          <button type='button' className='link' disabled={busy} onClick={() => void run(bridge.me.cancel, () => commit({ dialog: null }))}>
            Keep the one I have
          </button>
        </div>
      </>
    );
  if (now === 'second')
    return (
      <form onSubmit={(event) => submit(event, logIn, finish)}>
        <p>Your account asks for a second step. Type the code from your authenticator app, or a recovery code.</p>
        <Code />
        <Problem>{problem}</Problem>
        {button('Log in')}
        <div className='tools'>{other('login', 'Back')}</div>
      </form>
    );
  if (now === 'key')
    return (
      <form
        onSubmit={(event) =>
          submit(
            event,
            (value) => bridge.me.create(value('name')),
            () => show(),
          )
        }
      >
        <p>
          You get a key, a small file that proves the name is yours. It stays {place(mac)} and isn’t shared with your other devices or apps. You can still sign up later,
          with the same name.
        </p>
        <NameField name={me?.name} />
        <Seen />
        <Problem>{problem}</Problem>
        {button('Make my name and save the key')}
        {waiting}
        <div className='tools'>
          {other('join', 'Sign up with email')}
          <UseSavedKey onDone={finish} />
        </div>
      </form>
    );
  if (now === 'login')
    return (
      <form onSubmit={(event) => submit(event, logIn, finish)}>
        <p>Use the account from any Bitsocial app.</p>
        <Field label='Email' name='email' type='email' autoComplete='username' />
        <Field label='Password' name='password' type='password' autoComplete='current-password' hint='Nobody can reset it. If you forgot it, use the key you saved.' />
        <Problem>{problem}</Problem>
        {button('Log in')}
        {waiting}
        <div className='tools'>
          {other('join', 'Sign up')}
          <UseSavedKey onDone={finish} />
        </div>
        <Service host={host} onChange={setHost} />
      </form>
    );
  // Somebody who has a key already gets an account for it.
  return (
    <form onSubmit={(event) => submit(event, signUp, () => show('saved'))}>
      <p>
        {me?.kept
          ? `An account keeps your name, ${me.name}, and its key safe, and gives you a public profile. It works in every Bitsocial app.`
          : 'One account for every Bitsocial app, with a public profile. You need it to write, never to search, read or download.'}
      </p>
      <NameField name={me?.name} />
      <Field label='Email' name='email' type='email' autoComplete='username' hint='Never public.' />
      <Field
        label='Password'
        name='password'
        type='password'
        minLength={8}
        autoComplete='new-password'
        hint='At least 8 characters. Nobody can reset it, so you can save a copy of your key next.'
      />
      <div ref={check} />
      <Problem>{problem}</Problem>
      {button('Sign up')}
      {waiting}
      <div className='tools'>
        {other('login', 'I have an account')}
        {!me?.kept && (
          <>
            {other('key', 'Continue without email')}
            <UseSavedKey onDone={finish} />
          </>
        )}
      </div>
      <Seen />
      <Service host={host} onChange={setHost} />
    </form>
  );
}

// Logging out takes the key along, unless the reader wants to go on writing without the account.
export function LogOut({ me }: { me: Me }) {
  const mac = useApp((s) => s.mac);
  const { busy, failed, run } = useWork();
  const isHost = mac && !!me.profile && me.profile.where !== 'account';
  const out = (keep: boolean) => void run(() => bridge.me.logOut(keep)).then((done) => done && commit({ dialog: null }));
  return (
    <>
      <p>
        {isHost
          ? `Your profile runs ${me.profile?.where === 'node' ? 'on your own node' : 'on this Mac'}, so your key stays here and you can go on writing as ${me.name}.`
          : `This removes the key to ${me.name} from ${mac ? 'this Mac' : 'this browser'}. Log in again to get it back.`}
      </p>
      {!me.backedUp && (
        <p>
          You haven’t saved a copy of your key. If you forget your password, only that file can bring your name back.{' '}
          <button type='button' className='link' onClick={() => void bridge.me.save()}>
            Save it now
          </button>
        </p>
      )}
      <button type='button' className='primary' disabled={busy} onClick={() => out(isHost)}>
        {busy ? 'Logging out…' : 'Log out'}
      </button>
      {!isHost && (
        <div className='tools'>
          <button type='button' className='link' disabled={busy} onClick={() => out(true)}>
            Log out, but keep the key {mac ? 'on this Mac' : 'in this browser'}
          </button>
        </div>
      )}
      {failed && <Failure>That didn’t work. Try again in a moment.</Failure>}
    </>
  );
}
export function Forget({ me }: { me: Me }) {
  const mac = useApp((s) => s.mac);
  const isHost = mac && !!me.profile;
  if (isHost) return <p>This Mac needs your key for as long as it has your profile. Delete the profile first, or move it.</p>;
  return (
    <>
      <p>
        This deletes the key to <b>{me.name}</b> from {mac ? 'this Mac' : 'this browser'}. With the file you saved, you can use it again. Without that file, nobody can
        bring it back. What you wrote stays up.
      </p>
      <Act className='primary' on='forget'>
        Remove my key
      </Act>
    </>
  );
}
export function DropEarlier({ earlier }: { earlier: Earlier }) {
  const { busy, failed, run } = useWork();
  return (
    <>
      <p>
        Without a copy of this key, nobody can write as <b>{earlier.name}</b> again. What was written with it stays up.
      </p>
      <button
        type='button'
        className='primary'
        disabled={busy}
        onClick={() => void run(() => bridge.me.dropEarlier(earlier.key)).then((done) => done && commit({ dialog: null }))}
      >
        Delete this key
      </button>
      {failed && <Failure>It wasn’t deleted. Try again in a moment.</Failure>}
    </>
  );
}
