# Proposals: posting from the web, email sign-up and the pass

December 27, 2026. These wait for Tom's decision. Nothing here is built into the apps, and nothing is deployed.

## 1. How people post from the web app

A browser stops when its tab closes, so it cannot host a profile. It can still sign a post and hand it to a community.

**Proposal: a key that the person makes on purpose, in the browser, when they first post.**

1. Searching, downloading and reading stay as they are. Nobody is asked for anything.
2. On the first post, the app asks for a name and says what the post reveals. It then makes a key and has the person save a recovery file before the post goes out.
3. The post goes straight to the community. There is no account server.
4. **"Continue in the Mac app"** hands the same key to the Mac app, which can then host a profile for it. Everything posted before stays theirs.

This is not a temporary profile: the person makes it, names it and holds the only key. Without the recovery file, clearing the browser's data loses the key for good, and the app has to say so.

| Alternative | Why not first |
| --- | --- |
| Post only from the Mac app | Simplest, but phones and other computers could never reply |
| Passkeys | A passkey belongs to one domain. It would stop working on every mirror, and when the domain goes |
| Email sign-up | Needs a company or a person who runs it. See below |

**What it needs:** a browser can only reach a community through a computer with a public address, so posting needs the same helpers as [reading home-hosted communities in a browser](../profiles/README.md#in-a-browser).

## 2. Whether we still need email sign-up (BSIP-26)

**Proposal: not for launch.** With profiles on people's own Macs and keys in the browser, it would serve one group: people who only have a phone or a browser and want a hosted profile or a password reset by email.

- [BSIP-26](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-26.md) keeps the key encrypted, so the service cannot read it. It can still see email addresses and IP addresses, refuse people, and be ordered to do either.
- If we add it, someone independent of Forge has to run it, and the app must let people pick another service or none. We should have two such operators before it becomes a default.
- Until then, "Use a key you saved" covers moving between computers.

## 3. The People's Archive pass

| | Proposal | Why |
| --- | --- | --- |
| Name | **Curator Pass** | It says what the pass is for. "Archive Pass" or "Library Card" would suggest that reading needs one |
| Symbol | **CPASS** | Short, and in the style of the other clients' passes |
| Price | **$30 for a year, $60 for three** | The contract's standard plans. A vote has to cost enough that buying a hundred of them hurts |
| Paid in | ETH, at the Chainlink price | Built into the contract |

**What it does.** One vote in each of our directories, and posting without a captcha in communities that choose to accept it. **It never changes searching, downloading, reading, speed or the order of results.** No other client's pass counts in our directories, and any community can still be opened by its address from any client.

**The contract** is [MintPass](https://github.com/bitsocialnet/mintpass), unchanged, as a deployment of its own. A pass cannot be sold or moved, and it ends by itself. Name, symbol, prices and price feed can never be changed after deployment.

### Where the money goes (open)

| | Burn it | A Safe run by people independent of Forge |
| --- | --- | --- |
| Who profits | Nobody | The project, for hosting, seeders and legal help |
| Who can be pressured | Nobody holds anything | The signers |
| What it needs | Nothing | At least three to five named people outside Forge, and rules for spending |
| Can it change later | **Never** | Yes. The Safe can hand over to another address |

**Recommendation: burn it.** A pass that pays nobody is the easiest to defend, to users and in court. The cost is real: the project then has no income from passes, and this cannot be undone for that contract. If we want funding, the Safe has to be a new one, not the Safe planned for 5chan Pass and .bso fees. Ask the lawyer about both before choosing.

### What we rehearsed

On December 27, 2026, on a copy of MintPass at `38181a4`, on chains that existed only on one Mac:

- Deployment as "Curator Pass" passes every check of the repository's own script. On a copy of Ethereum's current state it used 2,345,278 gas, about 0.0026 ETH that day. Buying a pass used 145,025.
- With the burn address as recipient, all of the price arrived there and nothing stayed in the contract.
- [`@bitsocial/pubsub-voting`](https://github.com/bitsocialnet/pubsub-voting) 0.8.3 accepted the buyer's vote and refused everyone else's.
- In a test community that asks a question, the buyer posted without being asked, through [`@bitsocial/evm-contract-challenge`](https://github.com/bitsocialnet/evm-contract-challenge) 0.4.0. Someone without a pass was asked.
- A year later, both stopped accepting the pass.

**Not done:** a purchase page, wallets in the app, a whole directory vote between computers, and any deployment on a public or test network. Deploying needs a new entry in MintPass's `deploy/config.ts`, which is in another repository.

One thing to know before choosing: a pass ties a public vote to a wallet address, and everything that wallet has done is public too. The app should suggest a separate wallet.
