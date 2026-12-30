// The Curator Pass, which votes on who leads each section of the Forum. Underneath it is a MintPass
// (ERC-5192), and its votes are the ones of BSIP-18 and BSIP-19.
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { DirectorySlotView } from '../../directories/registry.ts';
import { CURATOR_PASS } from '../../directories/shipped.ts';
import { plural, short } from '../lib/format.ts';
import { topicName } from '../lib/library.ts';
import type { Library } from '../lib/library.ts';
import { bridge, commit } from '../store.ts';
import { Act, Outside } from './act.tsx';
import { Icon, SectionIcon } from './graphics.tsx';
import { BuyPass } from './pass-buy.tsx';

const priceOf = ({ annualUsd, threeYearUsd }: Library['directories']['pass']) => `$${annualUsd} a year, or $${threeYearUsd} for three years`;

// Where it matters: at the top of the Forum, and with the reader's profile.
export function PassCard({ library: { directories } }: { library: Library }) {
  const { pass, slots } = directories;
  return (
    <section className='pass-card'>
      <Icon name='pass' />
      <div>
        <h2>Curator Pass</h2>
        <p>
          Donate to the developers of this app, and vote on which community leads each of the {slots.length} sections. Votes cost money so that nobody can cheaply cast
          thousands. {priceOf(pass)}.{!pass.contract && ' It isn’t on sale yet.'}
        </p>
      </div>
      <Act className='secondary' on='pass'>
        {pass.contract ? 'Donate or vote' : 'See how it works'}
      </Act>
    </section>
  );
}

function Check() {
  const [wallet, setWallet] = useState('');
  const [answer, setAnswer] = useState('');
  const check = async (event: FormEvent) => {
    event.preventDefault();
    setAnswer('Checking…');
    const { error, supportsErc5192, eligible } = await bridge.directories.checkPass(wallet.trim());
    setAnswer(error || (!supportsErc5192 ? 'That contract isn’t a pass.' : eligible ? 'This wallet has a Curator Pass.' : 'This wallet has no Curator Pass.'));
  };
  return (
    <form className='look' onSubmit={(event) => void check(event)}>
      <label>
        Does a wallet have the pass?
        <input required value={wallet} onChange={({ target }) => setWallet(target.value)} spellCheck={false} autoComplete='off' placeholder='0x…' />
      </label>
      <button className='secondary'>Check</button>
      {answer && (
        <p className='hint' role='status'>
          {answer}
        </p>
      )}
    </form>
  );
}
function Contract({ pass }: { pass: Library['directories']['pass'] }) {
  const [saved, setSaved] = useState('');
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? '').trim();
    const done = await bridge.directories.setPassConfig({ contract: value('contract'), chainId: Number(value('chain')) || 1, rpcUrl: value('rpc') });
    setSaved(done ? 'Saved Curator Pass settings.' : 'Check the contract address, which starts with 0x, and the server address.');
  };
  return (
    <details className='technical'>
      <summary>Technical settings</summary>
      <p className='hint'>
        The pass is a MintPass, a token that can’t be passed on (ERC-5192). Votes are signed by your wallet and counted by every app itself (BSIP-18 and BSIP-19). To test
        another contract, name it here. Leave the address empty to use the app’s own pass.
      </p>
      <form className='connections' onSubmit={(event) => void save(event)}>
        <label>
          Contract address (ERC-5192)
          <input name='contract' defaultValue={pass.contract} spellCheck={false} placeholder='0x…' />
        </label>
        <div className='row-fields'>
          <label>
            Chain ID
            <input name='chain' defaultValue={String(pass.chainId)} placeholder='1 (Ethereum) or 11155111 (Sepolia)' />
          </label>
          <label>
            Ethereum server (RPC)
            <input name='rpc' defaultValue={pass.rpcUrl} spellCheck={false} />
          </label>
        </div>
        <div className='tools'>
          <button className='primary'>Save pass settings</button>
          {saved && (
            <span className='hint' role='status'>
              {saved}
            </span>
          )}
        </div>
      </form>
    </details>
  );
}

const leaderOf = ({ winner, candidates, nominations }: DirectorySlotView) =>
  winner ? `${winner.address} leads ${plural(candidates.length + nominations.length, 'community')}` : 'Nobody leads it yet';
const facts = [
  [
    'Why votes cost money',
    'Anyone can make a thousand wallets for free. If votes were free too, one spammer could outvote everybody else. The price makes that expensive.',
  ],
  ['Where the money goes', 'To Tom and Rinse, the two developers of this app. Not to a company, and not to the communities you vote for.'],
  ['One vote in every section', 'Every pass counts the same. You can change a vote or take it back at any time.'],
  ['Fewer questions', 'Communities can let holders post without a captcha.'],
  ['What you need', 'An Ethereum wallet with some ETH. No account, and it isn’t tied to your profile.'],
  ['When it ends', 'After the time you chose. If you donate again before that, the new time is added to what is left.'],
  ['What others see', 'Your votes are public, next to the address of your wallet. Use a separate wallet if you’d rather not show what else is in it.'],
  ['What never needs it', 'Searching, reading, downloading and writing.'],
  ['If you disagree', 'The app is open source. Anyone can make a version of it with another pass, or with none.'],
] as const;
export function PassPage({ library }: { library: Library }) {
  const { pass, slots } = library.directories;
  return (
    <div className='pass-page'>
      <section className='pass-head'>
        <div>
          <h2>{pass.name}</h2>
          <p>
            This pass is a way to donate to the developers of this app. With it you also vote on which community leads each section of the Forum, where people find
            sources and discussions first.
          </p>
          <Outside className='link' to={CURATOR_PASS.docsUrl}>
            How the pass is made
          </Outside>
        </div>
        <div className='pass-price'>
          <dl>
            <div>
              <dt>One year</dt>
              <dd>${pass.annualUsd}</dd>
            </div>
            <div>
              <dt>Three years</dt>
              <dd>${pass.threeYearUsd}</dd>
            </div>
          </dl>
          <p>{pass.contract ? `On ${pass.chainName}, at ${short(pass.contract)}` : 'Not on sale yet'}</p>
        </div>
      </section>
      {pass.contract && <BuyPass pass={pass} />}
      <dl className='pass-facts'>
        {facts.map(([label, text]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      {pass.contract && <Check />}
      <section className='lately'>
        <h2>What you vote on</h2>
        <ul className='pass-sections'>
          {slots.map((slot) => (
            <li key={`${slot.sourceId}:${slot.code}`}>
              <SectionIcon slot={slot} />
              <h3>
                <Act className='link' on='forum-section' value={slot.code}>
                  {topicName(slot.title)}
                </Act>
              </h3>
              <p>{leaderOf(slot)}</p>
              {pass.contract && (
                <button type='button' className='secondary' onClick={() => commit({ dialog: { kind: 'vote-slot', sourceId: slot.sourceId, code: slot.code } })}>
                  Vote
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
      <Contract pass={pass} />
    </div>
  );
}
