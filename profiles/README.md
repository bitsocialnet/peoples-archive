# Profiles

A profile is a page with a name, a picture, a few lines about you, the date you joined and short notes. Others can open it, follow it and see when you were last online. Searching, downloading and reading never need one.

One key is behind it, and your name and address belong to that key. The profile itself can live in three places, and you can move it at any time under **Profile → Move it**:

| | Online | Who runs it |
| --- | --- | --- |
| **With your account** | Day and night | The account service, `rpc.bitsocialforge.com` unless you name another. Forge is a company and could turn somebody away |
| **On your own Bitsocial node** | While your server is on | You |
| **On this Mac** | While your Mac is on | You, in the Mac app |

**Moving takes your key.** Your address stays the same and your followers see the new version. Old notes stay behind. Save a copy of the key when you sign up, because nobody can reset a forgotten password.

It is an ordinary Bitsocial community that only its owner can post to, as [BSIP-14](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-14.md) describes, so other Bitsocial apps can show it too.

## With an account

A Bitsocial account ([BSIP-26](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-26.md)) is an email and a password that work in every Bitsocial app. Your device makes the key, locks it with your password and hands the service only the locked one. It never sends the password. What the service knows is your email, your IP address and when you log in.

A node of the service signs new versions of the profile with a key of its own, so your key stays with you. Your key signs one short record that names that node. Whoever has your key can sign a newer record, which is why the profile can always leave.

Anyone can run an account service. Choose one under **Account service** when you sign up or log in. **Continue without email** skips all of this and only makes a key.

## When it runs on your Mac

Nobody has to be online all the time.

| | What happens |
| --- | --- |
| You close the window | The app stops, unless you turn on **Keep running when the window is closed**. With that on, you can also choose **Open at login**. Both are off at first |
| Your Mac is off | People who follow you in the Mac app have your last version and pass it on. They cannot change it, because it carries your signature |
| Nobody who follows you is online | Your profile can't be opened until one of you is back |
| A year without your Mac | Your last version ends. The app signs each version for a year, and again when it quits |
| You get another Mac | Use the key you saved. Your address stays the same and your followers see the new version. **Old notes don't move**, so your profile starts without them |
| You lose the key | Nobody can give you a new one |

Every profile shows when it was last online. A node that is on signs a new version every few minutes, so this can't be hidden.

## What others see

The app says this when you sign up and before you make a key.

- **Your words are public and can be copied.** Deleting a note removes it from your profile, not from everyone who has it.
- **Your email is not public.** Only the account service has it.
- **Your picture is on a site you choose.** That site sees the IP address of everyone who opens your profile. Only the profile shows it. In lists and messages, people see the first letter of your name.
- **If the profile runs on your Mac, your IP address** is visible to whoever loads it, to the servers that help them find it, and to the IPFS computers your node meets. It shows roughly where you are.
- **It connects things.** If you share a book from the same address, someone can guess that it was you.

To show less: pick a name you don't use elsewhere, turn on a VPN for the whole Mac before you make the profile, or keep the profile with your account or on a server.

## What it uses

The node in the Mac app only runs while your profile is on that Mac, or while you follow somebody. Measured on December 27, 2026, on an Apple silicon Mac:

| | Memory | Disk | Data |
| --- | --- | --- | --- |
| The node alone, on the public network, without a profile, for 30 minutes | 50 to 115 MB | Almost nothing | 11 MB received and 5 MB sent. Most of that was in the first 12 minutes, then about 13 MB an hour |
| A profile with 20 notes and one follower, on a private network, for 20 minutes | 30 to 70 MB | 6 MB | 23 KB received and 55 KB sent |

The app itself used about 640 MB with its window open and the whole catalogue loaded. With the window closed it used 270 to 290 MB, and less when the Mac needed the memory. In 20 minutes in the background, the app and the node together used about 6 seconds of processor time.

**A busy profile on the public network will use more data.** We have not measured one. The program for the node adds 71 MB to the app.

## On your own server

Run a [Bitsocial node](https://github.com/bitsocialnet/bitsocial-cli) on a computer that is always on. Put its address in **Settings → Change connections**, then choose **On your own Bitsocial node** on your profile page. This works in the web app too. The profile then stays online while your Mac is off, and people see the server's IP address. Its address contains the key to your node, so keep it to yourself.

## In a browser

Browsers can only connect to computers with a public address and a certificate. Most homes have neither, so **a profile or community on a home computer does not load in a browser by itself**. The Mac app can reach more of them. One of these helps:

- **A seeder.** Anyone with a server can run [bitsocial-seeder](https://github.com/bitsocialnet/bitsocial-seeder#readme). It keeps signed copies and serves them to browsers, and passes posts on to a community at home. Give it a file with the addresses to look after:

  ```json
  { "communities": [{ "address": "12D3KooW…", "publicKey": "12D3KooW…" }] }
  ```

  ```sh
  MAX_COMMUNITIES=0 COMMUNITY_EXTRA_LIST_SOURCES=/data/extra-communities.json docker compose up -d
  ```

- **Your own server,** as above, if it has a public address. The [reachability guide](https://github.com/bitsocialnet/bitsocial-cli/blob/master/docs/reachability.md) covers the certificate.
- **An open port.** The app can ask your router for one. It then also asks [libp2p.direct](https://libp2p.direct) for a certificate, a free service that was down for a time in late 2026. Not tested yet.

No single seeder is built in. A launch needs several, run by different people.

## Who helps computers find each other

You can change the routers and trackers under **Settings → Change connections**. Any one router is enough. All of them see your IP address and what you ask for.

| What | Who runs it |
| --- | --- |
| Routers `routing.lol`, `peers.pleb.bot`, `routerofbitsocial.xyz` | The Bitsocial project |
| Routers `peers.forumindex.com`, `peers.plebpubsub.xyz` | People outside the project. We have not confirmed who |
| Tracker `tracker.openwebtorrent.com` | The OpenWebTorrent project, which names no person |
| Tracker `tracker.webtorrent.dev` | Its operator is not named |
| The first computers a Mac's node meets (`bootstrap.libp2p.io`) | The IPFS project. Your node also uses IPFS's public directory of computers, to find some that connect it to people behind other home routers |

**A weak spot:** all five routers and one of the trackers are behind Cloudflare, so that one company could switch most of them off, or be told to. It also means we can't see from outside which servers they run on. Before launch, at least one router should run without it.

We left out `bsotracker.online` because it shares a server with Bitsocial Forge, which is a company. The library must not depend on one. The account service is the only thing here that a company runs by default, and nobody has to use it.

## What works today, and what needs pkc-js

[pkc-js](https://github.com/pkcprotocol/pkc-js) is the library under all Bitsocial apps.

| Works today, without changing it | Would need a change in pkc-js |
| --- | --- |
| Hosting, editing, deleting, and following | **Moving old notes to another Mac.** It can't export a community yet |
| Followers keep and pass on signed copies, also after a restart | **Followers in every app.** Only this app keeps copies today |
| A version that lasts a year. pkc-js signs for 48 hours, and the app signs the same version again | **A choice of lifetime**, so that apps don't have to sign twice |
| One address on any computer, with a saved key | **Meeting other computers.** With pkc-js's own router settings, Kubo drops its list of starting computers. A node behind a home router then stays hard to reach. The app sets this itself |

## What was tested

`corepack yarn test:profiles` runs several computers on a private network on one Mac: making, editing and deleting a profile, a follower passing it on while its owner is off, the follower restarting, a saved key on another computer, a profile on a server, and one that a node keeps for an account. `corepack yarn test:talk` signs up with an email in Chrome, makes a profile with a picture and a note, logs in from a second browser and logs out, against a stand-in account service with a real node. `node desktop/tests/people.ts` does the first part in the built Mac app, and opens a profile in the web app in Chrome.

The real account service is not open to the public yet, so **sign-up has not been tested against it.** On the public network we only ran an empty node. It found computers to relay for it within a minute. **Not tested:** a real profile on the public network, two homes behind different routers, an open port, and a seeder with this app.
