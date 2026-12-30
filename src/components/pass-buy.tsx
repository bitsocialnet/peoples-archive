// Donating and getting the pass, with the reader's own wallet.
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Address } from 'viem';
import { CURATOR_PASS } from '../../directories/shipped.ts';
import { day, short } from '../lib/format.ts';
import type { Library } from '../lib/library.ts';
import type { Offer, Outcome, Sent } from '../lib/pass-purchase.ts';
import { walletHere } from '../lib/wallet.ts';
import { useApp } from '../store.ts';
import { Outside } from './act.tsx';
import { Icon } from './graphics.tsx';

type Tools = typeof import('../lib/pass-purchase.ts');
type Pass = Library['directories']['pass'];
type Doing = '' | 'connecting' | 'paying' | 'waiting';

const problems: Record<ReturnType<Tools['problemOf']>, string> = {
  declined: 'You declined it in your wallet. Nothing was paid.',
  funds: 'There isn’t enough ETH in this wallet for the price and the network fee. Nothing was paid.',
  limit: 'A pass can be paid for ten years ahead at most. Nothing was paid.',
  price: 'The price of ETH isn’t available right now, so nothing was paid. Try again later.',
  switched: 'Your wallet uses another account now. Check the address above, then try again. Nothing was paid.',
  busy: 'Your wallet is being asked for this payment already, here or in another tab. Answer it there first.',
  unsafe: 'You can’t pay safely on this page. Open the app at an address that starts with https, in an up-to-date browser. Nothing was paid.',
  unsure: 'Your wallet didn’t say whether it paid. Look there before you try again.',
  other: 'That didn’t work, and nothing was paid.',
};
const YEAR = 365 * 86400;
const years = (seconds: number) => {
  const n = Math.round(seconds / YEAR);
  return n === 1 ? 'One year' : n === 3 ? 'Three years' : `${Math.round(seconds / 86400)} days`;
};

function Link({ to, children }: { to: string; children: string }) {
  return to ? (
    <Outside className='link' to={to}>
      {children}
    </Outside>
  ) : (
    <>{children}</>
  );
}

function Counter({ tools, pass }: { tools: Tools; pass: Pass }) {
  const [offer, setOffer] = useState<Offer | 'failed'>();
  const [wallet, setWallet] = useState<Address>();
  // When the wallet's pass ends. 0 is never had one, and nothing is not known yet.
  const [until, setUntil] = useState<number>();
  const [sent, setSent] = useState<Sent>();
  const [plan, setPlan] = useState(0);
  const [doing, setDoing] = useState<Doing>('');
  const [outcome, setOutcome] = useState<Outcome>();
  const [problem, setProblem] = useState('');
  const [now] = useState(Date.now);
  const { chainId } = pass;
  const eth = walletHere();
  const current = useRef<Address>(undefined);
  // Counts what the reader starts. Only the latest may change what the page says, because an earlier payment, or one
  // of an account that the reader has switched away from, can end at any time.
  const run = useRef(0);

  const load = () => void tools.readOffer(pass).then(setOffer, () => setOffer('failed'));
  const switchTo = async (address: Address | undefined) => {
    // Wallets also announce the account that they have just handed over.
    if (address && address === current.current) return;
    current.current = address;
    const mine = ++run.current;
    setDoing('');
    setWallet(address);
    setUntil(undefined);
    setOutcome(undefined);
    setProblem('');
    const earlier = address && tools.sentBefore(pass, address);
    setSent(earlier);
    if (!address) return;
    // What the contract says can be read again later, so a failed answer only hides the line about it.
    void tools.readUntil(pass, address).then(
      // It can arrive after a purchase, which only ever adds time.
      (seconds) => current.current === address && setUntil((known = 0) => Math.max(known, seconds)),
      () => {},
    );
    if (earlier) await settle(mine, address, earlier, tools.look);
  };
  const settle = async (mine: number, address: Address, payment: Sent, ask: Tools['look']) => {
    setDoing('waiting');
    const result = await ask(pass, address, payment);
    const isOver = result.is !== 'waiting' && result.is !== 'unknown';
    if (isOver) tools.forgetSent(pass, address, payment);
    if (run.current !== mine) return;
    setDoing('');
    setOutcome(result);
    if (!isOver) return;
    setSent(undefined);
    if (result.is === 'bought') setUntil(result.until);
  };
  useEffect(() => {
    load();
    if (!eth) return undefined;
    void tools.connect(eth, false).then(switchTo, () => {});
    const changed = (accounts: readonly Address[]) => void switchTo(accounts[0]);
    eth.on?.('accountsChanged', changed);
    return () => eth.removeListener?.('accountsChanged', changed);
    // This is mounted again for another contract, chain or server.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const failed = (error: unknown) => {
    const kind = tools.problemOf(error);
    setProblem(kind === 'other' || kind === 'unsure' ? `${problems[kind]} (${tools.reasonOf(error)})` : problems[kind]);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!eth || doing) return;
    const mine = ++run.current;
    setProblem('');
    setOutcome(undefined);
    try {
      if (!wallet) {
        setDoing('connecting');
        await switchTo(await tools.connect(eth, true));
        return;
      }
      const { payment, ask } = await tools.inTurn(pass, wallet, async () => {
        // Another tab may have paid in the meantime.
        const earlier = tools.sentBefore(pass, wallet);
        if (earlier) return { payment: earlier, ask: tools.look };
        setDoing('paying');
        const paid = await tools.buy(pass, eth, wallet, plan);
        tools.rememberSent(pass, wallet, paid);
        return { payment: paid, ask: tools.wait };
      });
      if (run.current !== mine) return;
      setSent(payment);
      await settle(mine, wallet, payment, ask);
    } catch (error) {
      // The page moves on to the wallet's new account first, which also clears what it said about the old one.
      const isSwitched = tools.problemOf(error) === 'switched';
      if (isSwitched)
        await tools
          .connect(eth, false)
          .then(switchTo)
          .catch(() => {});
      if (isSwitched || run.current === mine) failed(error);
    } finally {
      if (run.current === mine) setDoing('');
    }
  };

  if (offer === 'failed')
    return (
      <p className='error' role='alert'>
        The prices couldn’t be loaded.{' '}
        <button
          type='button'
          className='link'
          onClick={() => {
            setOffer(undefined);
            load();
          }}
        >
          Try again
        </button>
      </p>
    );
  if (!offer) return <p className='hint'>Getting the prices…</p>;
  const chosen = offer.plans[plan];
  const isOurs = offer.payout.toLowerCase() === CURATOR_PASS.payout.toLowerCase();
  const isValid = !!until && until * 1000 > now;
  const label = !wallet
    ? 'Connect your wallet'
    : isValid
      ? `Donate $${chosen.usd} and add ${years(chosen.seconds).toLowerCase()}`
      : `Donate $${chosen.usd} and get the pass`;
  return (
    <form className='pass-buy' onSubmit={(event) => void submit(event)}>
      {chainId !== 1 && (
        <p className='fit' data-kind='unknown'>
          This pass is on {pass.chainName}, not on Ethereum. It doesn’t count in the app that others use.
        </p>
      )}
      {!isOurs && (
        <p className='fit' data-kind='other'>
          <strong>This money doesn’t go to the address that the app’s developers named.</strong> {pass.isCustom && 'You chose another contract under Technical settings.'}
        </p>
      )}
      {outcome?.is === 'bought' && (
        <p className='verified-line' role='status'>
          <Icon name='verified' />
          <span>
            <strong>Thank you!</strong> Your pass is good until {day(outcome.until)}. Choose a section below to vote on.
          </span>
        </p>
      )}
      {wallet && (
        <p className='pass-wallet'>
          <span>Your wallet</span> <code>{wallet}</code>
          {!!until && <span role='status'>{isValid ? `Its pass is good until ${day(until)}.` : `Its pass ended on ${day(until)}.`}</span>}
        </p>
      )}
      {!sent && (
        <fieldset disabled={!!doing}>
          <legend>{isValid ? 'Add to your pass' : 'How long'}</legend>
          {offer.plans.map(({ id, seconds, usd, wei }) => (
            <label key={id}>
              <input type='radio' name='pass-plan' checked={plan === id} onChange={() => setPlan(id)} />
              <span>{years(seconds)}</span>
              <strong>${usd}</strong>
              <small>{tools.ethOf(wei)} ETH now</small>
            </label>
          ))}
        </fieldset>
      )}
      {!sent &&
        (eth ? (
          <button className='primary' disabled={!!doing}>
            {doing === 'connecting' ? 'Answer in your wallet…' : doing === 'paying' ? 'Confirm in your wallet…' : label}
          </button>
        ) : (
          <p className='fit' data-kind='unknown'>
            <strong>This browser has no Ethereum wallet.</strong> Add one to it, or open this page in the browser inside your wallet’s app.
          </p>
        ))}
      {sent && (
        <div className='fit' data-kind='unknown' role='status'>
          <p>
            <strong>
              {doing ? 'Your payment is on its way.' : outcome?.is === 'unknown' ? 'The network doesn’t know this payment.' : 'Your payment hasn’t arrived yet.'}
            </strong>{' '}
            {doing
              ? 'This usually takes less than a minute.'
              : outcome?.is === 'unknown'
                ? 'It may still be on its way. Start again only if your wallet says that it was cancelled or never sent.'
                : 'It still can, so don’t pay again. Your wallet can say more.'}{' '}
            <Link to={tools.explorerLink(chainId, 'tx', sent.hash)}>{short(sent.hash)}</Link>
          </p>
          {!doing && (
            <div className='inline-tools'>
              <button type='button' className='secondary' onClick={() => wallet && void settle(++run.current, wallet, sent, tools.look)}>
                Look again
              </button>
              {outcome?.is === 'unknown' && (
                <button
                  type='button'
                  className='quiet'
                  onClick={() => {
                    if (wallet) tools.forgetSent(pass, wallet, sent);
                    setSent(undefined);
                    setOutcome(undefined);
                  }}
                >
                  Start again
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {(problem || outcome?.is === 'cancelled' || outcome?.is === 'failed') && (
        <p className='error' role='alert'>
          {problem ||
            (outcome?.is === 'cancelled'
              ? 'The payment was cancelled in your wallet, so no time was added.'
              : 'The network refused the payment, so no time was added. Only its fee is gone.')}
        </p>
      )}
      <p className='hint'>
        The money goes to {isOurs && 'Tom and Rinse, at '}
        <Link to={tools.explorerLink(chainId, 'address', offer.payout)}>{offer.payout}</Link>. The network fee comes on top. Your wallet asks for 2% more in case the
        price of ETH moves, and what is left comes back at once.
      </p>
      <p className='hint'>The pass belongs to the wallet that pays, and votes show its address. It can’t be moved, sold or refunded, and it never renews by itself.</p>
    </form>
  );
}

export function BuyPass({ pass }: { pass: Pass }) {
  const mac = useApp((s) => s.mac);
  const [tools, setTools] = useState<Tools | 'failed'>();
  useEffect(() => {
    if (!mac) void import('../lib/pass-purchase.ts').then(setTools, () => setTools('failed'));
  }, [mac]);
  return (
    <section className='lately pass-shop'>
      <h2>Get the pass</h2>
      {mac ? (
        <p className='hint'>Ethereum wallets work in a browser, not in the Mac app. Open the web app in the browser that has your wallet to get the pass and to vote.</p>
      ) : tools === 'failed' ? (
        <p className='error' role='alert'>
          This part of the app couldn’t be loaded. Reload the page to try again.
        </p>
      ) : tools ? (
        <Counter key={`${pass.chainId}:${pass.contract}:${pass.rpcUrl}`} tools={tools} pass={pass} />
      ) : (
        <p className='hint'>Getting the prices…</p>
      )}
    </section>
  );
}
