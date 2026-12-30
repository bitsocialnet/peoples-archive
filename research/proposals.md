# Proposals: posting from the web, email sign-up and the pass

December 27, 2026. Tom accepted parts 1 and 2 that day. **On December 29 he reversed part 2:** both apps now offer the shared Bitsocial account, run by Forge by default, and part 1 is what **Continue without email** does. The pass's symbol and price still wait for a decision, and nothing is deployed.

## 1. How people post from the web app (decided)

A browser stops when its tab closes, so it cannot host a profile. It can still sign a post and hand it to a community.

**A key that the person makes on purpose, in the browser, when they first post.**

1. Searching, downloading and reading stay as they are. Nobody is asked for anything.
2. On the first post, the app asks for a name and says what the post reveals. It then makes a key and has the person save a recovery file before the post goes out.
3. The post goes straight to the community. There is no account server.
4. **Use a key you saved** in the Mac app takes the same file, and hosts a profile for it. Everything posted before stays theirs.

This is not a temporary profile: the person makes it, names it and holds the only key. Without the recovery file, clearing the browser's data loses the key for good, and the app says so.

| Alternative | Why not first |
| --- | --- |
| Post only from the Mac app | Simplest, but phones and other computers could never reply |
| Passkeys | A passkey belongs to one domain. It would stop working on every mirror, and when the domain goes |
| Email sign-up | Needs a company or a person who runs it. See below |

**What it needs:** a browser can only reach a community through a computer with a public address, so posting needs the same helpers as [reading home-hosted communities in a browser](../profiles/README.md#in-a-browser).

## 2. Whether we still need email sign-up (BSIP-26) (reversed on December 29)

What follows was the plan until then. Tom's reasons for the change: one account for every Bitsocial app is much easier for people, and profiles with a picture, a few lines and the date somebody joined matter to everyone, not only to Mac owners. Forge could turn somebody away, which he accepts because the key lets anyone take their profile elsewhere. The [current rules](../roadmap.md#accounts-and-profiles) are in the roadmap.

**Not for launch.** With profiles on people's own Macs and keys in the browser, it would serve one group: people who only have a phone or a browser and want a hosted profile or a password reset by email.

- [BSIP-26](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-26.md) keeps the key encrypted, so the service cannot read it. It can still see email addresses and IP addresses, refuse people, and be ordered to do either.
- If we add it, someone independent of Forge has to run it, and the app must let people pick another service or none. We should have two such operators before it becomes a default.
- Until then, "Use a key you saved" covers moving between computers.

## 3. The People's Archive pass

| | Proposal | Why |
| --- | --- | --- |
| Name | **People's Archive Curator Pass**, with a plain apostrophe | Decided. See below |
| Symbol | **`CPASS`** | Short, and in the style of the other clients' passes |
| Price | **$30 for a year, $60 for three** | The contract's standard plans. A vote has to cost enough that buying a hundred of them hurts |
| Paid in | ETH, at the Chainlink price | Built into the contract |

**What it does.** One vote in each of our directories, and posting without a captcha in communities that choose to accept it. **It never changes searching, downloading, reading, speed or the order of results.** No other client's pass counts in our directories, and any community can still be opened by its address from any client.

**The contract** is [MintPass](https://github.com/bitsocialnet/mintpass), unchanged, as a deployment of its own. A pass cannot be sold or moved, and it ends by itself. Name, symbol, prices and price feed can never be changed after deployment.

### The name (decided)

Tom chose **People's Archive Curator Pass** on December 27, 2026. It says whose pass it is and what it is for. "People's Archive Gold" would have sounded like a better library for those who pay, and the pass gives readers nothing.

### Where the money goes (decided)

Tom decided on December 27–28, 2026 that the pass always funds him and Rinse through the Safe they already use for .bso fees. That Safe belongs to Tom and Rinse (not Forge), so no separate Safe is needed. The payout address can still be moved later by that Safe alone.

One thing to settle before deployment:

- **Legal advice.** Whoever earns from a library is an easier target than a library that nobody earns from. Courts in the United States look at that when they decide who answers for other people's infringement. Our own list has only public-domain books, but anyone can publish another list. The same lawyer should confirm that we may call a payment that comes with a vote a donation, and how it is taxed.

### How we describe it

Tom asked on December 29, 2026 that wherever the app or a sale page presents the pass, it says two things: the pass is a way to donate to the developers of this app, and votes cost money because free ones could be spammed from any number of free wallets. It also says that anyone can fork the app and change or remove the pass.

Two limits on the wording. A price makes buying many votes expensive, not impossible, so we never say that it stops them. Buyers also get a vote for their money, so we always name it next to the word donation, and never call the payment charitable or tax-deductible.

### What we rehearsed

On December 27, 2026, on a copy of MintPass at `38181a4`, on chains that existed only on one Mac:

- Deployment as "Curator Pass" passes every check of the repository's own script. On a copy of Ethereum's current state it used 2,345,278 gas, about 0.0026 ETH that day. Buying a pass used 145,025.
- Under its full name, on a plain local chain, the contract returned the right name, symbol and token details.
- With the burn address as recipient, all of the price arrived there and nothing stayed in the contract.
- [`@bitsocial/pubsub-voting`](https://github.com/bitsocialnet/pubsub-voting) 0.8.3 accepted the buyer's vote and refused everyone else's.
- In a test community that asks a question, the buyer posted without being asked, through [`@bitsocial/evm-contract-challenge`](https://github.com/bitsocialnet/evm-contract-challenge) 0.4.0. Someone without a pass was asked.
- A year later, both stopped accepting the pass.

**Built in this repository (ready once a contract is deployed):**

- Canonical BSIP-18 criteria CID/topic derivation (`directories/shipped.ts`, `directories/voting.ts`), byte-identical to `@bitsocial/pubsub-voting` 0.8.3.
- Live `@bitsocial/pubsub-voting` gossipsub sync, nomination tallying, and signed EIP-712 `Ballot` broadcasting wired into the Bitsocial node's Helia libp2p stack (`indexers/voting-node.ts`) for both the Mac app and the web app, verified with a two-peer convergence test (`directories/pubsub-voting.test.ts`).
- In-app **Forum → Curator Pass** page with the price and what the pass does, and its **Technical settings** for configuring contract address, chain ID, and RPC URL, checking ERC-5192 pass balance, connecting an EIP-1193 wallet (`window.ethereum`), and casting/broadcasting signed votes.
- **Get the pass** on the same page (`src/components/pass-buy.tsx`, `src/lib/pass-purchase.ts`): prices read from the contract, buying and renewing with a browser wallet, and the address that the money goes to. It shows once a contract is set. The pass goes to the wallet that pays. Wallets don't reach the Mac app, so there it points to the web app. `tests/pass.ts` buys, renews and votes with the real contract on a local chain.

**Checklist for Tom before public `CPASS` launch (external to this repo):**

1. Complete legal review (`CPASS` proceeds go to Tom and Rinse's existing Safe).
2. Confirm final `CPASS` pricing/plans and merge the entry into [`bitsocialnet/mintpass`](https://github.com/bitsocialnet/mintpass) (`deploy/config.ts`), but only after 5chan Pass and Seedit Gold are deployed: their runbook checks the checksum of that file.
3. Deploy the MintPass contract (first on Sepolia, then mainnet) and set the mainnet address in `CURATOR_PASS` (`directories/shipped.ts`), which puts the pass on sale. The Sepolia contract doesn't go there: testers name its address, chain ID 11155111 and a Sepolia server (RPC) under **Forum → Curator Pass → Technical settings**.
4. Buy one real pass on the deployed site and vote with it.

One thing to know before choosing: a pass ties a public vote to a wallet address, and everything that wallet has done is public too. The app suggests using a separate wallet.
