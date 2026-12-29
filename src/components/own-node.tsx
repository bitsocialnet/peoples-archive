// How a reader runs their own profile: a guide, with the address of their node at the end of it.
import { useEffect, useState } from 'react';
import type { SyntheticEvent } from 'react';
import type { Library } from '../lib/library.ts';
import { isNode } from '../lib/network.ts';
import { ownNodeGuide } from '../lib/project.ts';
import { bridge, finish, useApp } from '../store.ts';
import { Act, Outside } from './act.tsx';
import { Icon } from './graphics.tsx';
import { Failure } from './people.tsx';

type System = 'mac' | 'linux' | 'windows';
const systems: Record<System, string> = { mac: 'Mac', linux: 'Linux', windows: 'Windows' };
// Prints the whole address, so that nobody has to look for the file with the key.
const addressCommand = (system: System, start: string): string =>
  system === 'windows'
    ? `"${start}/$(Get-Content "$env:LOCALAPPDATA\\bitsocial\\Data\\auth-key")"`
    : `echo "${start}/$(cat ${system === 'mac' ? '~/Library/Application\\ Support' : '~/.local/share'}/bitsocial/auth-key)"`;

function Command({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className='command'>
      <code>{children}</code>
      <button type='button' className='link' onClick={() => void navigator.clipboard.writeText(children).then(() => setCopied(true))}>
        <Icon name='copy' />
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

const problems: Record<string, string> = {
  address: 'That isn’t a complete address. It starts with ws://localhost, or with wss:// if the node is on another computer.',
  refused: 'Your node answered, but the key at the end of the address is wrong. Copy the whole address again.',
  // A browser doesn't say whether the node is off or refused the key.
  service:
    'Your node didn’t answer. Check that it is running, and that you copied the whole address. If your browser asks whether this site may connect to your computer, allow it. Safari may block that, so try another browser or the Mac app.',
  move: 'Your node answered, but the profile couldn’t be put there. Try again later.',
};
function Address({ hasProfile }: { hasProfile: boolean }) {
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    void bridge.connections().then(({ node }) => setAddress((typed) => typed || node));
  }, []);
  // The node is tried first. Nothing is saved or moved unless it answers.
  const move = async (): Promise<string> => {
    const node = address.trim();
    if (!node || !isNode(node)) return 'address';
    const told = await bridge.me.checkNode(node);
    if ('problem' in told) return told.problem;
    const before = await bridge.connections();
    if (before.node !== node && !(await bridge.setConnections({ ...before, node }))) return 'address';
    if (await bridge.me.move('node')) return '';
    if (before.node !== node) await bridge.setConnections(before);
    return 'move';
  };
  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    const found = await move().catch(() => 'move');
    setBusy(false);
    setProblem(found);
    if (found) return;
    // That form may still be open behind this one, with the connections from before.
    finish({ kind: 'connections' });
    finish({ kind: 'own-node' });
  };
  return (
    <form onSubmit={(event) => void submit(event)}>
      <label className='field'>
        Address of your node
        <input
          name='own-node'
          type='password'
          required
          maxLength={300}
          autoComplete='off'
          spellCheck={false}
          placeholder='ws://localhost:9138/…'
          value={address}
          onChange={({ target }) => setAddress(target.value)}
        />
        <small>It has the key to your node in it, so don’t show it to anybody.</small>
      </label>
      <p className='hint'>
        The app then also asks this node, and no other server, to find communities and people. Whoever loads your profile sees the node’s IP address.
        {hasProfile && ' Your name, picture and words move along. Your notes stay behind.'}
      </p>
      {problem && <Failure>{problems[problem] ?? problems.service}</Failure>}
      <button className='primary' disabled={busy}>
        {busy ? 'One moment…' : hasProfile ? 'Move my profile there' : 'Make my profile there'}
      </button>
    </form>
  );
}

export function OwnNode({ library: { me, service } }: { library: Library }) {
  const mac = useApp((s) => s.mac);
  const [system, setSystem] = useState<System>('mac');
  const [isHere, setIsHere] = useState(true);
  const where = me?.profile?.where;
  return (
    <div className='own-node'>
      <p>
        {me?.account?.host ?? service} doesn’t have to keep your profile online. A computer of yours that is always on can do it, with a free program called a Bitsocial
        node. Your address stays the same.
      </p>
      {mac && where !== 'mac' && (
        <p className='hint'>
          Is this Mac on most of the time? Then you don’t need any of this. Choose <b>On this Mac</b> on your profile page, and the app does the rest.
        </p>
      )}
      <div className='which-node'>
        <label>
          The node runs on
          <select value={isHere ? 'here' : 'other'} onChange={({ target }) => setIsHere(target.value === 'here')}>
            <option value='here'>this computer</option>
            <option value='other'>another computer or a server</option>
          </select>
        </label>
        <label>
          Its system
          <select value={system} onChange={({ target }) => setSystem(target.value as System)}>
            {(Object.keys(systems) as System[]).map((name) => (
              <option key={name} value={name}>
                {systems[name]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ol>
        <li>
          <h3>Install it</h3>
          <p>
            Get{' '}
            <Outside className='link' to='https://nodejs.org/en/download'>
              Node.js
            </Outside>
            , version 24 or newer. Then open {system === 'windows' ? 'PowerShell' : 'a terminal'} on that computer and type:
          </p>
          <Command>npm install -g @bitsocial/bitsocial-cli</Command>
        </li>
        <li>
          <h3>Start it</h3>
          <p>Your profile is online for as long as this runs.</p>
          <Command>{isHere ? 'bitsocial daemon' : 'bitsocial daemon --requireAuthKey'}</Command>
        </li>
        <li>
          <h3>Let browsers in</h3>
          <p>In a second window. It asks your router to let people through, and says so if that didn’t work. Without it, your profile may not open in a browser.</p>
          <Command>bitsocial reachability setup</Command>
        </li>
        {!isHere && (
          <li>
            <h3>Connect the two computers</h3>
            <p>
              The connection has to be encrypted. The simplest way is{' '}
              <Outside className='link' to='https://tailscale.com/download'>
                Tailscale
              </Outside>
              , a company’s app that is free for personal use. Install it on both computers, then type this on the one with the node. It prints a name that ends in
              .ts.net.
            </p>
            <Command>tailscale serve --bg 9138</Command>
          </li>
        )}
        <li>
          <h3>Copy its address</h3>
          <p>{isHere ? 'This prints it:' : 'This prints it. Put the name from the step before in place of NAME.ts.net.'}</p>
          <Command>{addressCommand(system, isHere ? 'ws://localhost:9138' : 'wss://NAME.ts.net')}</Command>
        </li>
        <li>
          <h3>Paste it here</h3>
          {where === 'node' ? (
            <p>Your profile is on your own node already. You can change its address under Connections, in Settings.</p>
          ) : me?.kept ? (
            <Address hasProfile={!!where} />
          ) : (
            <>
              <p>You need a name first. You can sign up, or go without an account, and then come back here.</p>
              <div className='tools'>
                <Act className='link' on='account'>
                  {me?.step ? 'Finish signing up' : 'Sign up'}
                </Act>
                {!me?.step && (
                  <Act className='link' on='account' value='key'>
                    Continue without email
                  </Act>
                )}
              </div>
            </>
          )}
        </li>
      </ol>
      <Outside className='link' to={ownNodeGuide}>
        Docker, your own domain, and what to do when it doesn’t work
      </Outside>
    </div>
  );
}
