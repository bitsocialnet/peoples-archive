// Topics: which collections readers rank first on each one. Underneath they are BSIP-19 directory slots,
// voted on with the Curator Pass (CPASS) under BSIP-18. The page keeps all of that behind a click.
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { DirectorySlotView, DirectorySource } from '../../directories/registry.ts';
import { buildVoteTypedData, deriveCriteriaIdentity } from '../../directories/voting.ts';
import { buildCriteriaManifest, NAMESPACE } from '../../directories/shipped.ts';
import { isKey, isName } from '../../indexers/address.ts';
import { plural, short } from '../lib/format.ts';
import { topicName } from '../lib/library.ts';
import type { Library } from '../lib/library.ts';
import { bridge, commit } from '../store.ts';
import { Act } from './act.tsx';
import { Icon } from './graphics.tsx';

type EthereumProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

const getEthereum = (): EthereumProvider | undefined => (window as unknown as { ethereum?: EthereumProvider }).ethereum;

async function signSlotBallot(params: {
  eth: EthereumProvider;
  passContract: string;
  chainId: number;
  sourceId: string;
  code: string;
  slotTitle: string;
  targetKey: string;
  targetName?: string;
}): Promise<string> {
  const { eth, passContract, chainId, sourceId, code, slotTitle, targetKey, targetName } = params;
  const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
  const voter = accounts[0];
  if (!voter) throw Error('No wallet account selected.');
  const eligibility = await bridge.directories.checkPass(voter);
  if (!eligibility.eligible) throw Error(eligibility.error || `The wallet ${short(voter)} has no Curator Pass.`);
  const votes = [{ communityPublicKey: targetKey, ...(targetName && isName(targetName) && { communityName: targetName }), vote: 1 }];
  // Prefer live chain-head sample block & frozen v1 ballot typed data from @bitsocial/pubsub-voting.
  const prepared = await bridge.directories.prepareVote(sourceId, code, votes);
  let blockNumber: number;
  let cid: string;
  let typedDataJson: string;
  let contestId: string;
  if (prepared.ok) {
    blockNumber = prepared.blockNumber;
    cid = prepared.criteriaCid;
    typedDataJson = prepared.typedDataJson;
    contestId = `${NAMESPACE}-dir-${code}-vote${chainId === 1 ? '' : '-test'}-1`;
  } else {
    const manifest = buildCriteriaManifest(passContract, chainId, chainId !== 1);
    const entry = manifest.contests.find((c) => c.contestId.includes(`-dir-${code}-vote`)) ?? {
      name: slotTitle,
      contestId: `${NAMESPACE}-dir-${code}-vote-1`,
    };
    const criteria = { ...manifest.defaults, ...entry };
    const derived = await deriveCriteriaIdentity(criteria);
    cid = derived.cid;
    contestId = criteria.contestId;
    blockNumber = Math.floor(Date.now() / 1000 / 12);
    typedDataJson = JSON.stringify(buildVoteTypedData(derived.cidBytes, chainId, blockNumber, votes));
  }
  const signature = (await eth.request({ method: 'eth_signTypedData_v4', params: [voter, typedDataJson] })) as string;
  // Broadcast over live gossipsub via @bitsocial/pubsub-voting when peers are available; always keep local copy.
  const broadcast = prepared.ok ? await bridge.directories.publishVote(sourceId, code, { voter, votes, blockNumber, signature }) : null;
  await bridge.directories.recordVote(sourceId, code, {
    criteriaCid: cid,
    contestId,
    voter,
    bucketBlock: blockNumber,
    timestamp: Math.floor(Date.now() / 1000),
    votes,
    signature,
    weight: 1,
  });
  if (broadcast?.ok) {
    return `Your vote for ${targetName ?? short(targetKey)} went to ${plural(broadcast.recipientCount, 'other reader')}.`;
  }
  return `Your vote for ${targetName ?? short(targetKey)} is saved on this device. No other reader could be reached yet.`;
}

function SourceBar({ sources, onImport }: { sources: DirectorySource[]; onImport: (id: string) => void }) {
  return (
    <section className='dir-sources'>
      <div className='dir-sources-head'>
        <h3>Where topics come from</h3>
        <button type='button' className='quiet' onClick={() => commit({ dialog: { kind: 'directory-source' } })}>
          <Icon name='plus' />
          Add a source
        </button>
      </div>
      <ul>
        {sources.map((src) => (
          <li key={src.id}>
            <div>
              <strong>{src.name}</strong>
              <code>{src.namespace}</code>
              <span className='hint'>{src.baseUrl || 'Comes with the app. Votes arrive from other readers.'}</span>
            </div>
            <div className='inline-tools'>
              <button type='button' className='quiet' onClick={() => onImport(src.id)}>
                Import snapshot
              </button>
              <label className='switch'>
                <input type='checkbox' role='switch' checked={src.enabled} onChange={({ target }) => void bridge.directories.toggleSource(src.id, target.checked)} />
                {src.enabled ? 'On' : 'Off'}
              </label>
              {!src.builtIn && (
                <button type='button' className='quiet' onClick={() => void bridge.directories.removeSource(src.id)}>
                  Remove
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WinnerNotices({ slots }: { slots: DirectorySlotView[] }) {
  const [busyKey, setBusyKey] = useState('');
  const [noticeError, setNoticeError] = useState('');
  const notices = slots.flatMap((s) => (s.winnerNotice ? [s.winnerNotice] : []));
  if (!notices.length) return null;
  const resolve = async (sourceId: string, code: string, choice: 'switch' | 'keep-both' | 'keep-current') => {
    const key = `${sourceId}:${code}`;
    setBusyKey(key);
    setNoticeError('');
    const ok = await bridge.directories.resolveWinner(sourceId, code, choice).catch(() => false);
    setBusyKey('');
    if (!ok) setNoticeError('The new one can’t be reached right now, so nothing changed.');
  };
  return (
    <section className='dir-notices' role='status'>
      {notices.map((n) => {
        const key = `${n.sourceId}:${n.code}`;
        const busy = busyKey === key;
        return (
          <div key={key} className='fit' data-kind='other'>
            <p>
              <strong>{`Readers chose a new favourite for ${topicName(n.title)}.`}</strong> {n.newWinner.address} now comes first. You follow {n.currentAddress}. Nothing
              changes unless you switch.
            </p>
            <div className='inline-tools'>
              <button type='button' className='primary' disabled={busy} onClick={() => void resolve(n.sourceId, n.code, 'switch')}>
                {busy ? 'Switching…' : 'Switch'}
              </button>
              <button type='button' className='secondary' disabled={busy} onClick={() => void resolve(n.sourceId, n.code, 'keep-both')}>
                Keep both
              </button>
              <button type='button' className='quiet' disabled={busy} onClick={() => void resolve(n.sourceId, n.code, 'keep-current')}>
                Keep mine
              </button>
            </div>
          </div>
        );
      })}
      {noticeError && (
        <p className='error' role='alert'>
          {noticeError}
        </p>
      )}
    </section>
  );
}

const hasContent = (slot: DirectorySlotView) => slot.candidates.length + slot.nominations.length > 0;

function SlotCard({ slot, hasPass }: { slot: DirectorySlotView; hasPass: boolean }) {
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState('');

  const follow = async (mode: 'top3' | 'winner') => {
    setBusy(true);
    setFeedback('');
    const res = await bridge.directories.followSlot(slot.sourceId, slot.code, mode).catch(() => ({ added: 0, followed: [], reason: 'worker' }));
    setBusy(false);
    if (res.followed.length) {
      setFeedback(res.added ? `Added ${plural(res.added, 'collection')}.` : 'You already have all of these.');
    } else if (res.reason === 'empty') {
      setFeedback('Nobody has shared anything on this topic yet.');
    } else if (res.reason === 'none-added') {
      setFeedback('There was nothing to add. The collections may be offline, or you already have 64.');
    } else {
      setFeedback('Nobody who has them answered. Try again later.');
    }
  };

  const syncLive = async () => {
    setSyncing(true);
    setFeedback('');
    const res = await bridge.directories.syncContest(slot.sourceId, slot.code).catch(() => ({ ok: false as const, reason: 'No other voter could be reached.' }));
    setSyncing(false);
    setFeedback(res.ok ? `Got votes for ${plural(res.ranking.length, 'community')} from ${plural(res.peers, 'other reader')}.` : res.reason);
  };

  const tallyByKey = new Map(slot.tally.map((t) => [t.publicKey, t]));
  const followCount = slot.topThree.length || Math.min(3, slot.nominations.length);
  const votes = (n = 0) => (n ? ` ${plural(n, 'vote')}.` : '');
  return (
    <article className='topic-card' data-code={slot.code}>
      <div className='topic-head'>
        <div>
          <h2>{topicName(slot.title)}</h2>
          {slot.description && <p>{slot.description}</p>}
        </div>
        <div className='tools'>
          {followCount > 0 && (
            <button type='button' className='primary' disabled={busy} onClick={() => void follow('top3')}>
              {busy ? 'Adding…' : followCount === 1 ? 'Add it' : `Add the best ${followCount}`}
            </button>
          )}
          {hasPass && (
            <button type='button' className='secondary' onClick={() => commit({ dialog: { kind: 'vote-slot', sourceId: slot.sourceId, code: slot.code } })}>
              Vote
            </button>
          )}
        </div>
      </div>

      {hasContent(slot) && (
        <ol className='ranking'>
          {slot.candidates.map((c, place) => (
            <li key={c.address}>
              <span className='rank'>{place + 1}</span>
              <div>
                <strong title={c.publicKey}>{c.address}</strong>
                {place < 3 && <small>{`Searched when you add this topic.${votes(c.publicKey ? tallyByKey.get(c.publicKey)?.weight : 0)}`}</small>}
              </div>
              <Act className='quiet' on='add-collection' value={c.address}>
                See its collections
              </Act>
            </li>
          ))}
          {slot.nominations.map((n) => (
            <li key={'nom:' + n.publicKey}>
              <span className='rank'>New</span>
              <div>
                <strong title={n.publicKey}>{n.name ?? short(n.publicKey)}</strong>
                <small>{`${plural(n.weight, 'vote')} so far.`}</small>
              </div>
              <Act className='quiet' on='add-collection' value={n.name && n.nameResolved !== false ? n.name : n.publicKey}>
                See its collections
              </Act>
            </li>
          ))}
        </ol>
      )}

      {slot.subscription && (
        <div className='topic-sub'>
          <label className='switch'>
            <input
              type='checkbox'
              role='switch'
              checked={slot.subscription.autoSwitch}
              onChange={({ target }) => void bridge.directories.setAutoSwitch(slot.sourceId, slot.code, target.checked)}
            />
            Always use whichever comes first
          </label>
          {slot.subscription.previousAddress && (
            <button
              type='button'
              className='link'
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setFeedback('');
                void bridge.directories
                  .resolveWinner(slot.sourceId, slot.code, 'undo')
                  .then((ok) => {
                    if (!ok) setFeedback('The one you had before can’t be reached right now.');
                  })
                  .finally(() => setBusy(false));
              }}
            >
              Go back to the one before
            </button>
          )}
        </div>
      )}

      {feedback && (
        <p className='hint' role='status'>
          {feedback}
        </p>
      )}

      <details className='technical'>
        <summary>Technical details</summary>
        {slot.rules.length > 0 && (
          <ul className='rules'>
            {slot.rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        )}
        <dl>
          <dt>Directory slot (BSIP-19)</dt>
          <dd>{`/${slot.code}/, revision ${slot.revision}, from ${slot.sourceName}`}</dd>
          {slot.contest && (
            <>
              <dt>Vote (BSIP-18)</dt>
              <dd>{slot.contest.contestId}</dd>
              <dt>Gossipsub topic</dt>
              <dd>{slot.contest.topic}</dd>
            </>
          )}
          {slot.subscription && (
            <>
              <dt>Following</dt>
              <dd>{slot.subscription.subscribedAddresses.join(', ')}</dd>
            </>
          )}
        </dl>
        {slot.contest && (
          <button type='button' className='secondary' disabled={syncing} onClick={() => void syncLive()}>
            {syncing ? 'Getting votes…' : 'Get the latest votes'}
          </button>
        )}
      </details>
    </article>
  );
}

export function TopicsPage({ library }: { library: Library }) {
  const { sources, slots, pass, checking } = library.directories;
  const filled = slots.filter(hasContent);
  const empty = slots.filter((slot) => !hasContent(slot));
  const hasPass = !!pass.contract;
  const card = (slot: DirectorySlotView) => <SlotCard key={`${slot.sourceId}:${slot.code}`} slot={slot} hasPass={hasPass} />;

  return (
    <div className='page topics-page'>
      <header>
        <h1>Topics</h1>
        <p>
          {filled.length ? 'The best collections on each topic, as readers voted.' : 'Readers will vote here for the best collections on each topic. Nobody has yet.'}
        </p>
        <div className='tools'>
          {filled.length > 0 && (
            <button type='button' className='secondary' disabled={checking} onClick={() => void bridge.directories.refresh(true)}>
              <Icon name='refresh' />
              {checking ? 'Checking…' : 'Check for new votes'}
            </button>
          )}
          <Act className='link' on='route' value='collections'>
            Back to your collections
          </Act>
        </div>
      </header>

      <WinnerNotices slots={slots} />
      {filled.map(card)}

      <details className='technical topic-settings'>
        <summary>Technical settings</summary>
        <p className='hint'>
          Topics are BSIP-19 directory slots. Communities compete for each one, and holders of the {pass.name} vote in public. Adding a topic takes the collections of its
          first three communities, so losing one costs no books.
        </p>
        <SourceBar sources={sources} onImport={(sourceId) => commit({ dialog: { kind: 'import-snapshot', sourceId } })} />
        <button type='button' className='secondary' onClick={() => commit({ dialog: { kind: 'curator-pass' } })}>
          Curator Pass
        </button>
        {empty.length > 0 && (
          <>
            <h3>Topics with nothing in them yet</h3>
            {empty.map(card)}
          </>
        )}
      </details>
    </div>
  );
}

export function AddDirectorySourceDialog() {
  const [name, setName] = useState('');
  const [namespace, setNamespace] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const res = await bridge.directories.addSource({ name, namespace, baseUrl });
    setBusy(false);
    if (res.ok) commit({ dialog: null });
    else setError(res.reason);
  };

  return (
    <>
      <p>
        A source is a folder on any website, in the BSIP-19 Format 1 layout. It holds <code>&lt;namespace&gt;-directories-defaults.json</code> and one{' '}
        <code>&lt;namespace&gt;-&lt;code&gt;-directory.json</code> per slot.
      </p>
      <form className='connections' onSubmit={(e) => void submit(e)}>
        <label>
          Source name
          <input required maxLength={60} value={name} onChange={({ target }) => setName(target.value)} placeholder='Independent Book Directory' />
        </label>
        <label>
          Namespace
          <input required maxLength={64} spellCheck={false} value={namespace} onChange={({ target }) => setNamespace(target.value)} placeholder='open-library' />
        </label>
        <label>
          Address of the folder
          <input
            required
            maxLength={300}
            spellCheck={false}
            value={baseUrl}
            onChange={({ target }) => setBaseUrl(target.value)}
            placeholder='https://raw.githubusercontent.com/org/lists/main/open-library-directories/'
          />
        </label>
        {error && (
          <p className='error' role='alert'>
            {error}
          </p>
        )}
        <div className='tools'>
          <button className='primary' disabled={busy}>
            {busy ? 'Adding…' : 'Add source'}
          </button>
        </div>
      </form>
    </>
  );
}

export function ImportSnapshotDialog({ sourceId }: { sourceId: string }) {
  const [raw, setRaw] = useState('');
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    const res = await bridge.directories.importSnapshot(sourceId, raw);
    if (res.ok) commit({ dialog: null });
    else setError(res.reason);
  };

  return (
    <>
      <p>Paste a BSIP-19 Format 1 directory snapshot JSON to load or test candidates offline without a remote server.</p>
      <form className='connections' onSubmit={(e) => void submit(e)}>
        <label>
          Snapshot JSON
          <textarea
            rows={8}
            required
            spellCheck={false}
            value={raw}
            onChange={({ target }) => setRaw(target.value)}
            placeholder={'{\n  "schemaVersion": 1,\n  "revision": 2,\n  "directoryCode": "books",\n  "communities": [{ "address": "books.bso", "score": 1 }]\n}'}
          />
        </label>
        {error && (
          <p className='error' role='alert'>
            {error}
          </p>
        )}
        <div className='tools'>
          <button className='primary' disabled={!raw.trim()}>
            Import snapshot
          </button>
        </div>
      </form>
    </>
  );
}

export function CuratorPassDialog({ library }: { library: Library }) {
  const { pass } = library.directories;
  const [contract, setContract] = useState(pass.contract);
  const [chainId, setChainId] = useState(String(pass.chainId));
  const [rpcUrl, setRpcUrl] = useState(pass.rpcUrl);
  const [wallet, setWallet] = useState('');
  const [checkResult, setCheckResult] = useState<string>('');
  const [savedMsg, setSavedMsg] = useState('');

  const saveConfig = async (event: FormEvent) => {
    event.preventDefault();
    setSavedMsg('');
    const ok = await bridge.directories.setPassConfig({ contract: contract.trim(), chainId: Number(chainId) || 1, rpcUrl: rpcUrl.trim() });
    setSavedMsg(ok ? 'Saved Curator Pass settings.' : 'Check the contract address, which starts with 0x, and the server address.');
  };

  const checkWallet = async () => {
    setCheckResult('Checking…');
    const res = await bridge.directories.checkPass(wallet.trim());
    if (res.error) setCheckResult(res.error);
    else if (!res.supportsErc5192) setCheckResult('This contract isn’t an ERC-5192 pass.');
    else setCheckResult(res.eligible ? 'This wallet has a Curator Pass.' : 'This wallet has no Curator Pass.');
  };

  return (
    <>
      <p>
        {`Holders vote for the best collections on each topic, and can skip captchas in communities that accept it. It costs $${pass.annualUsd} a year, or $${pass.threeYearUsd} for three.`}
      </p>
      <p className='hint'>It never changes searching, downloading or reading. Your votes are public and tied to a wallet address, so consider a separate wallet.</p>
      <div className='fit' data-kind={pass.contract ? 'made' : 'unknown'}>
        <p>
          <strong>{pass.contract ? 'In use.' : 'Not available yet.'}</strong>{' '}
          {pass.contract ? `The contract is ${short(pass.contract)} on ${pass.chainName}.` : 'Nobody can buy one yet. The settings below are for testing.'}
        </p>
      </div>
      <form className='connections' onSubmit={(e) => void saveConfig(e)}>
        <label>
          Contract address (ERC-5192)
          <input value={contract} onChange={({ target }) => setContract(target.value)} spellCheck={false} placeholder='0x…' />
        </label>
        <div className='row-fields'>
          <label>
            Chain ID
            <input value={chainId} onChange={({ target }) => setChainId(target.value)} placeholder='1 (Ethereum) or 84532 (Base Sepolia)' />
          </label>
          <label>
            Ethereum server (RPC)
            <input value={rpcUrl} onChange={({ target }) => setRpcUrl(target.value)} spellCheck={false} />
          </label>
        </div>
        <div className='tools'>
          <button className='primary'>Save pass settings</button>
          {savedMsg && <span className='hint'>{savedMsg}</span>}
        </div>
      </form>
      <div className='subpanel'>
        <label>
          Does a wallet have the pass?
          <input value={wallet} onChange={({ target }) => setWallet(target.value)} spellCheck={false} placeholder='0x wallet address' />
        </label>
        <button type='button' className='secondary' disabled={!wallet.trim()} onClick={() => void checkWallet()}>
          Check
        </button>
        {checkResult && <p className='hint'>{checkResult}</p>}
      </div>
    </>
  );
}

export function VoteSlotDialog({ sourceId, code, library }: { sourceId: string; code: string; library: Library }) {
  const slot = library.directories.slots.find((s) => s.sourceId === sourceId && s.code === code);
  const { pass } = library.directories;
  const [choiceKey, setChoiceKey] = useState(slot?.candidates[0]?.publicKey ?? '');
  const [customKey, setCustomKey] = useState('');
  const [customName, setCustomName] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!slot) return <p>This topic is no longer here.</p>;

  const castVote = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setStatus('');
    const targetKey = (choiceKey === '__custom__' || !slot.candidates.length ? customKey : choiceKey).trim();
    const matched = slot.candidates.find((c) => c.publicKey === targetKey);
    const targetName = (matched?.address ?? customName.trim().toLowerCase()) || undefined;
    if (!isKey(targetKey)) {
      setError('Enter the key of the community. It starts with 12D3KooW.');
      return;
    }
    if (targetName && !isName(targetName) && !isKey(targetName)) {
      setError('The name of a community ends in .bso.');
      return;
    }
    if (!pass.contract) {
      setError('The Curator Pass isn’t available yet.');
      return;
    }
    const eth = getEthereum();
    if (!eth) {
      setError('No Ethereum wallet found. Open this page in a browser that has one, then try again.');
      return;
    }
    setBusy(true);
    try {
      setStatus(
        await signSlotBallot({
          eth,
          passContract: pass.contract,
          chainId: pass.chainId,
          sourceId,
          code,
          slotTitle: slot.title,
          targetKey,
          targetName,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voting cancelled.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p>Which community has the best collections on this topic? You need a {pass.name} in your Ethereum wallet. Your vote is public.</p>
      {!pass.contract && (
        <div className='fit' data-kind='unknown'>
          <p>
            <strong>The Curator Pass isn’t available yet.</strong>{' '}
            <button type='button' className='link' onClick={() => commit({ dialog: { kind: 'curator-pass' } })}>
              Curator Pass settings
            </button>
          </p>
        </div>
      )}
      <form className='connections' onSubmit={(e) => void castVote(e)}>
        {slot.candidates.length > 0 && (
          <label>
            Community
            <select value={choiceKey} onChange={({ target }) => setChoiceKey(target.value)}>
              {slot.candidates.map((c) => (
                <option key={c.address} value={c.publicKey ?? ''}>
                  {c.address}
                  {c.publicKey ? '' : ' (its key is missing)'}
                </option>
              ))}
              <option value='__custom__'>Another community</option>
            </select>
          </label>
        )}
        {(choiceKey === '__custom__' || !slot.candidates.length || !choiceKey) && (
          <>
            <label>
              Its key
              <input required value={customKey} onChange={({ target }) => setCustomKey(target.value)} spellCheck={false} placeholder='12D3KooW…' />
            </label>
            <label>
              Its name, if it has one
              <input value={customName} onChange={({ target }) => setCustomName(target.value)} spellCheck={false} placeholder='my-books.bso' />
            </label>
          </>
        )}
        {slot.contest && (
          <details className='technical'>
            <summary>Technical details</summary>
            <dl>
              <dt>Gossipsub topic</dt>
              <dd>{slot.contest.topic}</dd>
            </dl>
          </details>
        )}
        {status && (
          <p className='verified-line' role='status'>
            <Icon name='verified' />
            {status}
          </p>
        )}
        {error && (
          <p className='error' role='alert'>
            {error}
          </p>
        )}
        <div className='tools'>
          <button className='primary' disabled={busy}>
            {busy ? 'Confirm in your wallet…' : 'Vote'}
          </button>
        </div>
      </form>
    </>
  );
}
