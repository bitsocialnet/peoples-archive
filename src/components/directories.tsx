// BSIP-19 Directories, pluggable directory sources, top-3 list merging, and
// People's Archive Curator Pass (CPASS / BSIP-18) voting & nominations UI.
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { DirectorySlotView, DirectorySource } from '../../directories/registry.ts';
import { buildVoteTypedData, deriveCriteriaIdentity } from '../../directories/voting.ts';
import { buildCriteriaManifest, NAMESPACE } from '../../directories/shipped.ts';
import { isKey, isName } from '../../indexers/address.ts';
import { plural, short } from '../lib/format.ts';
import type { Library } from '../lib/library.ts';
import { bridge, commit } from '../store.ts';
import { Act } from './act.tsx';
import { Icon, Mark } from './graphics.tsx';

type EthereumProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

const getEthereum = (): EthereumProvider | undefined => (window as unknown as { ethereum?: EthereumProvider }).ethereum;

async function signSlotBallot(params: {
  eth: EthereumProvider;
  passContract: string;
  passSymbol: string;
  chainId: number;
  sourceId: string;
  code: string;
  slotTitle: string;
  targetKey: string;
  targetName?: string;
}): Promise<string> {
  const { eth, passContract, passSymbol, chainId, sourceId, code, slotTitle, targetKey, targetName } = params;
  const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
  const voter = accounts[0];
  if (!voter) throw Error('No wallet account selected.');
  const eligibility = await bridge.directories.checkPass(voter);
  if (!eligibility.eligible) throw Error(eligibility.error || `Wallet ${short(voter)} does not hold a ${passSymbol} pass.`);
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
    return `Signed BSIP-18 ballot broadcast to ${plural(broadcast.recipientCount, 'peer')} for ${targetName ?? short(targetKey)} (CID ${short(broadcast.cid)}).`;
  }
  return `Signed BSIP-18 ballot recorded locally for ${targetName ?? short(targetKey)}${broadcast && !broadcast.ok ? ` (gossipsub broadcast pending: ${broadcast.reason})` : ''}.`;
}

function SourceBar({ sources, onImport }: { sources: DirectorySource[]; onImport: (id: string) => void }) {
  return (
    <section className='dir-sources'>
      <div className='dir-sources-head'>
        <h2>Directory sources</h2>
        <button type='button' className='quiet' onClick={() => commit({ dialog: { kind: 'directory-source' } })}>
          <Icon name='plus' />
          Add source
        </button>
      </div>
      <ul>
        {sources.map((src) => (
          <li key={src.id}>
            <div>
              <strong>{src.name}</strong>
              <code>{src.namespace}</code>
              <span className='hint'>{src.baseUrl || 'Local slots + live BSIP-18 pubsub voting (no GitHub repo required)'}</span>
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
    if (!ok) setNoticeError(`Could not reach the new winner for /${code}/ right now. Your current lists stay unchanged.`);
  };
  return (
    <section className='dir-notices' role='status'>
      {notices.map((n) => {
        const key = `${n.sourceId}:${n.code}`;
        const busy = busyKey === key;
        return (
          <div key={key} className='fit' data-kind='other'>
            <p>
              <strong>{`/${n.code}/ has a new winner (revision ${n.revision}).`}</strong> <code>{n.newWinner.address}</code> now ranks first (you currently follow{' '}
              <code>{n.currentAddress}</code>). Your existing subscriptions stay unchanged unless you choose to switch.
            </p>
            <div className='inline-tools'>
              <button type='button' className='primary' disabled={busy} onClick={() => void resolve(n.sourceId, n.code, 'switch')}>
                {busy ? 'Switching…' : 'Switch to new winner'}
              </button>
              <button type='button' className='secondary' disabled={busy} onClick={() => void resolve(n.sourceId, n.code, 'keep-both')}>
                Keep both
              </button>
              <button type='button' className='quiet' disabled={busy} onClick={() => void resolve(n.sourceId, n.code, 'keep-current')}>
                Keep current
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

function SlotCard({ slot }: { slot: DirectorySlotView }) {
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState('');

  const follow = async (mode: 'top3' | 'winner') => {
    setBusy(true);
    setFeedback('');
    const res = await bridge.directories.followSlot(slot.sourceId, slot.code, mode).catch(() => ({ added: 0, followed: [], reason: 'worker' }));
    setBusy(false);
    if (res.followed.length) {
      setFeedback(
        res.added
          ? `Added ${plural(res.added, 'book list')} from ${plural(res.followed.length, 'community')}.`
          : `Checked ${plural(res.followed.length, 'community')} (all available lists were already added).`,
      );
    } else if (res.reason === 'empty') {
      setFeedback('No community holds this slot yet.');
    } else if (res.reason === 'none-added') {
      setFeedback('No book lists could be followed from this slot (no active lists available or 64-list limit reached).');
    } else {
      setFeedback('Could not reach the communities in this slot right now. Try again later.');
    }
  };

  const syncLive = async () => {
    setSyncing(true);
    setFeedback('');
    const res = await bridge.directories.syncContest(slot.sourceId, slot.code).catch(() => ({ ok: false as const, reason: 'Could not reach pubsub network.' }));
    setSyncing(false);
    if (res.ok) {
      setFeedback(`Synced BSIP-18 topic (${plural(res.peers, 'peer')}, ${plural(res.ranking.length, 'voted community')}).`);
    } else {
      setFeedback(res.reason);
    }
  };

  const tallyByKey = new Map(slot.tally.map((t) => [t.publicKey, t]));
  const totalVotes = [...slot.tally, ...slot.nominations].reduce((n, r) => n + r.weight, 0);
  const followCount = slot.topThree.length || Math.min(3, slot.nominations.length);

  return (
    <article className='dir-slot'>
      <div className='dir-slot-head'>
        <div>
          <h2>{slot.title}</h2>
          {slot.description && <p>{slot.description}</p>}
          <p className='statusline'>
            <code>{`/${slot.code}/`}</code>
            <span className='origin'>{slot.sourceName}</span>
            <span className='origin'>{`Revision ${slot.revision}`}</span>
            {slot.candidates.length > 0 && <span className='origin'>{plural(slot.candidates.length, 'candidate')}</span>}
            {totalVotes > 0 && <span className='origin'>{`${totalVotes} CPASS vote${totalVotes === 1 ? '' : 's'}`}</span>}
            {slot.contest?.peers !== undefined && <span className='origin'>{plural(slot.contest.peers, 'voting peer')}</span>}
          </p>
        </div>
        <div className='dir-slot-actions'>
          {followCount > 0 && (
            <button type='button' className='primary' disabled={busy} onClick={() => void follow('top3')}>
              {busy ? 'Reading top 3…' : slot.topThree.length ? `Follow top ${followCount}` : `Follow top ${followCount} voted`}
            </button>
          )}
          {slot.contest && (
            <button type='button' className='secondary' disabled={syncing} onClick={() => void syncLive()}>
              <Icon name='refresh' />
              {syncing ? 'Syncing votes…' : 'Sync live votes'}
            </button>
          )}
          <button type='button' className='secondary' onClick={() => commit({ dialog: { kind: 'vote-slot', sourceId: slot.sourceId, code: slot.code } })}>
            <Icon name='vote' />
            Vote / nominate
          </button>
        </div>
      </div>

      {slot.candidates.length === 0 && slot.nominations.length === 0 ? (
        <p className='hint'>
          No community holds <code>{`/${slot.code}/`}</code> yet. Nominate any community with Curator Pass (<code>CPASS</code>), sync live BSIP-18 votes, import a
          snapshot, or add a custom directory source.
        </p>
      ) : (
        <ol className='dir-candidates'>
          {slot.candidates.map((c, idx) => {
            const votes = c.publicKey ? tallyByKey.get(c.publicKey) : undefined;
            const inTop3 = idx < 3;
            return (
              <li key={c.address} className={inTop3 ? 'top3' : ''}>
                <span className='rank'>{idx === 0 ? '#1 Winner' : `#${idx + 1}`}</span>
                <div className='cand-info'>
                  <strong>{c.address}</strong>
                  {c.publicKey && <code>{short(c.publicKey)}</code>}
                  <small>
                    {inTop3 ? 'Merged into slot search' : 'Standby candidate'}
                    {c.score !== undefined ? ` · score ${c.score}` : ''}
                    {votes ? ` · ${votes.weight} CPASS vote${votes.weight === 1 ? '' : 's'}` : ''}
                    {votes?.chainVerified === true ? ' · on-chain verified' : votes?.chainVerified === false ? ' · verifying…' : ''}
                  </small>
                </div>
                <Act className='quiet' on='add-indexer' value={c.address}>
                  Inspect lists
                </Act>
              </li>
            );
          })}
          {slot.nominations.map((n) => (
            <li key={'nom:' + n.publicKey} className={slot.candidates.length === 0 ? 'top3' : ''}>
              <span className='rank'>Voted</span>
              <div className='cand-info'>
                <strong>{n.name ?? short(n.publicKey)}</strong>
                <code>{short(n.publicKey)}</code>
                <small>
                  {`${n.weight} CPASS vote${n.weight === 1 ? '' : 's'}`}
                  {n.chainVerified === true ? ' · on-chain verified' : n.chainVerified === false ? ' · verifying…' : ' · live nomination'}
                </small>
              </div>
              <Act className='quiet' on='add-indexer' value={n.name && n.nameResolved !== false ? n.name : n.publicKey}>
                Inspect lists
              </Act>
            </li>
          ))}
        </ol>
      )}

      {slot.subscription && (
        <div className='dir-sub'>
          <span className='hint'>Following by address: {slot.subscription.subscribedAddresses.map((a) => short(a)).join(', ')}</span>
          <label className='switch'>
            <input
              type='checkbox'
              role='switch'
              checked={slot.subscription.autoSwitch}
              onChange={({ target }) => void bridge.directories.setAutoSwitch(slot.sourceId, slot.code, target.checked)}
            />
            Auto-switch on new winner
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
                    if (!ok) setFeedback('Could not reach the previous community right now.');
                  })
                  .finally(() => setBusy(false));
              }}
            >
              Undo switch
            </button>
          )}
        </div>
      )}

      {feedback && (
        <p className='hint' role='status'>
          {feedback}
        </p>
      )}

      {slot.rules.length > 0 && (
        <details>
          <summary>
            Slot rules & contest details <Icon name='right' />
          </summary>
          <ol className='slot-rules'>
            {slot.rules.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ol>
          {slot.contest && (
            <dl>
              <dt>BSIP-18 contest</dt>
              <dd>{slot.contest.contestId}</dd>
              <dt>Gossipsub topic</dt>
              <dd>{slot.contest.topic}</dd>
            </dl>
          )}
        </details>
      )}
    </article>
  );
}

export function DirectoriesPage({ library }: { library: Library }) {
  const { directories } = library;
  const { sources, slots, pass, checking } = directories;

  return (
    <div className='indexers directories-page'>
      <header>
        <h1>Directories</h1>
        <p>
          Named slots such as <code>/books/</code> and <code>/papers/</code> that communities compete for under BSIP-19. Following a slot merges book lists from its top
          three ranked communities, so losing the winner costs no books.
        </p>
        <div className='tools'>
          <button type='button' className='primary' disabled={checking} onClick={() => void bridge.directories.refresh(true)}>
            <Icon name='refresh' />
            {checking ? 'Refreshing…' : 'Refresh directories'}
          </button>
          <button type='button' className='secondary' onClick={() => commit({ dialog: { kind: 'directory-source' } })}>
            <Icon name='plus' />
            Add directory source
          </button>
          <button type='button' className='secondary' onClick={() => commit({ dialog: { kind: 'curator-pass' } })}>
            <Icon name='verified' />
            {`Curator Pass (${pass.symbol})`}
          </button>
        </div>
      </header>

      <WinnerNotices slots={slots} />
      <SourceBar sources={sources} onImport={(sourceId) => commit({ dialog: { kind: 'import-snapshot', sourceId } })} />

      {slots.length === 0 ? (
        <p className='hint'>No enabled directory sources. Turn one on above or add a custom BSIP-19 directory URL.</p>
      ) : (
        slots.map((slot) => <SlotCard key={`${slot.sourceId}:${slot.code}`} slot={slot} />)
      )}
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
        Add any BSIP-19 Format 1 directory source hosted over HTTPS. The folder should contain <code>&lt;namespace&gt;-directories-defaults.json</code> and one{' '}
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
          HTTPS folder URL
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
            {busy ? 'Adding…' : 'Add directory source'}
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
    setSavedMsg(ok ? 'Saved Curator Pass settings.' : 'Check the EVM contract address (0x…) and RPC URL.');
  };

  const checkWallet = async () => {
    setCheckResult('Checking ERC-5192 pass balance…');
    const res = await bridge.directories.checkPass(wallet.trim());
    if (res.error) setCheckResult(res.error);
    else if (!res.supportsErc5192) setCheckResult('This contract does not declare ERC-5192 soulbound support.');
    else setCheckResult(res.eligible ? `Eligible — wallet holds ${res.balance} ${pass.symbol} pass.` : `Wallet holds 0 ${pass.symbol} passes.`);
  };

  return (
    <>
      <p>
        <b>{pass.name}</b> (<code>{pass.symbol}</code>) is an ERC-5192 soulbound MintPass ({`$${pass.annualUsd}/year or $${pass.threeYearUsd} for 3 years`}) for BSIP-18
        directory voting and skipping captchas in communities that accept it.
      </p>
      <p className='hint'>
        It never changes searching, downloading, reading, speed, or result order. A pass ties your public vote to a wallet address, so consider using a separate wallet.
      </p>
      <div className='fit' data-kind={pass.contract ? 'made' : 'unknown'}>
        <p>
          <strong>{pass.contract ? 'Contract configured.' : 'Awaiting contract deployment.'}</strong>{' '}
          {pass.contract
            ? `Active on ${pass.chainName} (${short(pass.contract)}).`
            : 'Once Tom deploys the MintPass CPASS contract (or for local testnet rehearsal), enter its address below.'}
        </p>
      </div>
      <form className='connections' onSubmit={(e) => void saveConfig(e)}>
        <label>
          CPASS ERC-5192 contract address
          <input value={contract} onChange={({ target }) => setContract(target.value)} spellCheck={false} placeholder='0x… (leave empty until deployed)' />
        </label>
        <div className='row-fields'>
          <label>
            Chain ID
            <input value={chainId} onChange={({ target }) => setChainId(target.value)} placeholder='1 (Ethereum) or 84532 (Base Sepolia)' />
          </label>
          <label>
            Ethereum RPC URL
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
          Check wallet eligibility
          <input value={wallet} onChange={({ target }) => setWallet(target.value)} spellCheck={false} placeholder='0x wallet address' />
        </label>
        <button type='button' className='secondary' disabled={!wallet.trim()} onClick={() => void checkWallet()}>
          Check CPASS balance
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

  if (!slot) return <p>Directory slot not found.</p>;

  const castVote = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setStatus('');
    const targetKey = (choiceKey === '__custom__' || !slot.candidates.length ? customKey : choiceKey).trim();
    const matched = slot.candidates.find((c) => c.publicKey === targetKey);
    const targetName = (matched?.address ?? customName.trim().toLowerCase()) || undefined;
    if (!isKey(targetKey)) {
      setError('Enter a valid community public key starting with 12D3KooW…');
      return;
    }
    if (targetName && !isName(targetName) && !isKey(targetName)) {
      setError('Optional community name must end in .bso.');
      return;
    }
    if (!pass.contract) {
      setError('Configure or deploy the CPASS contract in Curator Pass settings first.');
      return;
    }
    const eth = getEthereum();
    if (!eth) {
      setError('No EVM wallet detected in this window. Connect a browser wallet (or open the web app with a wallet extension) to sign your EIP-712 vote.');
      return;
    }
    setBusy(true);
    try {
      setStatus(
        await signSlotBallot({
          eth,
          passContract: pass.contract,
          passSymbol: pass.symbol,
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
      <p>
        Vote for a candidate or nominate a new community for <b>{slot.title}</b> using <b>{pass.name}</b> (<code>{pass.symbol}</code>). Per BSIP-19, live tallies are
        shown without changing the snapshot winner until tally finalization is settled.
      </p>
      {!pass.contract && (
        <div className='fit' data-kind='unknown'>
          <p>
            <strong>CPASS contract not configured yet.</strong>{' '}
            <button type='button' className='link' onClick={() => commit({ dialog: { kind: 'curator-pass' } })}>
              Configure Curator Pass
            </button>
          </p>
        </div>
      )}
      <form className='connections' onSubmit={(e) => void castVote(e)}>
        {slot.candidates.length > 0 && (
          <label>
            Candidate
            <select value={choiceKey} onChange={({ target }) => setChoiceKey(target.value)}>
              {slot.candidates.map((c) => (
                <option key={c.address} value={c.publicKey ?? ''}>
                  {c.address}
                  {c.publicKey ? ` (${short(c.publicKey)})` : ' (needs public key)'}
                </option>
              ))}
              <option value='__custom__'>Nominate another community…</option>
            </select>
          </label>
        )}
        {(choiceKey === '__custom__' || !slot.candidates.length || !choiceKey) && (
          <>
            <label>
              Community public key (12D3KooW…)
              <input required value={customKey} onChange={({ target }) => setCustomKey(target.value)} spellCheck={false} placeholder='12D3KooW…' />
            </label>
            <label>
              Community .bso name (optional)
              <input value={customName} onChange={({ target }) => setCustomName(target.value)} spellCheck={false} placeholder='my-books.bso' />
            </label>
          </>
        )}
        {slot.contest && (
          <p className='hint'>
            <Mark /> Contest topic: <code>{slot.contest.topic}</code>
          </p>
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
            {busy ? 'Waiting for wallet…' : `Sign ${pass.symbol} vote`}
          </button>
        </div>
      </form>
    </>
  );
}
