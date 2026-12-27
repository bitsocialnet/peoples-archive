# What can older file-sharing apps teach us?

Checked December 27, 2026. **Files outlived the companies that indexed them. Search, names and chat often did not.** We read documentation, source code, studies and legal reports, and installed nothing.

| App | Search | What breaks without the central part | Why people stay online | Who can link a person to files |
|---|---|---|---|---|
| Soulseek | One server passes it on | Sign-in, search, finding people, chat | Upload queues, rooms, donor perks | The server, and any user |
| Nicotine+ | The same server | The same, and open transfers | The same, plus a background mode | The same |
| eMule | eD2k servers, or Kad with none | eD2k search. Kad carries on | Waiting time and credits | Servers, Kad nodes, other users |
| RetroShare | Friend to friend | No central part, but you need friends | Friends rely on each other's computers | Direct friends |
| Direct Connect | One hub at a time | That hub's search and chat | Hub rules, slots, chat | The hub and everyone in it |

## Soulseek

* **Search.** Every search goes to [one server](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/doc/SLSKPROTOCOL.md#server-code-26), which passes it to [fast users who spread it to others](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/doc/SLSKPROTOCOL.md#server-code-102). Computers with a match answer directly. The server also handles sign-in, [addresses](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/doc/SLSKPROTOCOL.md#server-code-3), rooms and private messages. All of that stops without it.
* **Offline.** Your files leave search. The server [resends private messages](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/doc/SLSKPROTOCOL.md#server-code-22) you missed. It also [recycles your username](https://www.slsknet.org/news/faq-page) after 30 days without a login, unless you have donor privileges.
* **Sharing.** Uploads wait in a queue, and the downloader can [ask for their place](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/doc/SLSKPROTOCOL.md#peer-code-51). One request returns [someone's whole shared library](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/doc/SLSKPROTOCOL.md#peer-code-5). The developer refused automatic bans for people who share nothing and built [an automatic message](https://www.slsknet.org/news/node/523) instead.
* **Privacy.** A search [carries your username](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/doc/SLSKPROTOCOL.md#distributed-code-3) to strangers' computers. Any user can turn a username into an IP address through the server. The protocol is [not encrypted](https://github.com/nicotine-plus/nicotine-plus#legal-and-privacy), so someone watching the connection can read it.
* **Pressure.** SACEM and SCPP, two French music bodies, [took Soulseek to court in Nanterre](https://www.itespresso.fr/p2p-soulseek-poursuivi-par-la-sacem-et-la-scpp-23669.html) in 2008. We found no ruling. PayPal [cut off donations in October 2015](https://www.eff.org/deeplinks/2016/02/kafkaesque-battle-soulseek-and-paypal-and-why-free-speech-defenders-should-be), [restored them in February 2016](https://www.slsknet.org/news/) and [stopped again in February 2018](https://www.eff.org/deeplinks/2018/06/following-copyright-law-should-be-enough-even-when-payment-processors-say-it-isnt). Donations fell sharply under the replacement. The server now sends clients [a list of phrases to leave out of results](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/doc/SLSKPROTOCOL.md#server-code-160).

## Nicotine+

Nicotine+ is an open-source app for the same network, so search and privacy work the same way.

* **Server loss.** When the server connection ends, the code [closes every peer connection too](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/pynicotine/slskproto.py#L1615-L1644). We don't know if the official app does.
* **Staying on.** Closing the window [asks what to do](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/pynicotine/gtkgui/mainwindow.py#L1330-L1341). One choice is running in the background.
* **Sharing.** [The defaults](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/pynicotine/config.py#L207-L220) are three upload slots, and 100 files or 10,000 MB queued per person. People [take turns](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/pynicotine/uploads.py#L515-L560), after donors and chosen friends. Folders can be public, for buddies or for trusted buddies. An [optional plugin](https://github.com/nicotine-plus/nicotine-plus/blob/9ef069a051ba55998cb0f1bc6f36ba9c87b84cf6/pynicotine/plugins/leech_detector/__init__.py) asks people who share nothing to share.
* **Pressure.** We found no legal action against it. Soulseek's rules [tolerate other apps](https://www.slsknet.org/news/node/681) that support every feature, including donor perks.

## eMule, eD2k and Kad

* **Search.** On eD2k, your app [sends its full file list to a server](https://www.emule-project.net/home/perl/help.cgi?l=1&rm=show_topic&topic_id=232), which answers searches. Kad spreads the index across users and needs only one known user to join. Files move directly between people either way.
* **Offline.** Kad forgets a file's sources after [5 hours and its keywords after 24](https://www.eurecom.edu/publication/2885/download/rs-publi-2885.pdf) unless the owner publishes again. In that study, from 2006 onwards, the median session was 155 minutes for people online at the first check and 75 for those who appeared later that day. Only about 20% of those already on for two hours stayed another 24.
* **Staying on.** Your place in a queue is [waiting time multiplied by credit](https://www.emule-project.net/home/perl/help.cgi?l=1&rm=show_topic&topic_id=104). Credit is [kept by the person you uploaded to](https://www.emule-project.net/home/perl/help.cgi?l=1&rm=show_topic&topic_id=134) and counts only with them. The FAQ says to [leave eMule running](https://www.emule-project.net/home/perl/help.cgi?l=1&rm=show_topic&topic_id=309). It can also [start with Windows, sit in the tray and prevent standby](https://www.emule-project.net/home/perl/help.cgi?l=1&rm=show_topic&topic_id=107). Even so, [about 80% of users shared nothing](https://infoscience.epfl.ch/bitstreams/f13f846c-3598-434c-af2b-bf67c5791a41/download) in a crawl from 2003 and 2004.
* **Browsing and chat.** Viewing someone's library is [refused by default](https://www.emule-project.net/home/perl/help.cgi?l=1&rm=show_topic&topic_id=141). Private chat runs [directly between users](https://www.emule-project.net/home/perl/help.cgi?l=1&rm=show_topic&topic_id=1271), and [IRC](https://www.emule-project.net/home/perl/help.cgi?l=1&rm=show_topic&topic_id=140) provides the rooms.
* **Privacy.** With its operator's consent, researchers recorded [almost 90 million IP addresses](https://arxiv.org/pdf/0809.3415) at one server in ten weeks. A single fake user logged [871,445 people in 15 days](https://arxiv.org/pdf/0904.3215). On Kad, one team with about 65,000 fake nodes saw [1.5 million users in a day](https://www.eurecom.fr/publication/2324/download/ce-steimo-071001.pdf) while watching 1/256 of the network. Obfuscation hides the protocol, [not the person](https://www.emule-project.net/home/perl/help.cgi?l=1&rm=show_topic&topic_id=848).
* **Pressure on servers.** Belgian and Swiss authorities [shut Razorback2](https://www.jcvignoli.com/blog/wp-content/files/mpaa_communique_razorback.pdf) on February 21, 2006. A monitoring firm [saw no change in traffic](https://www.infoworld.com/article/2183555/update-swiss-belgians-close-edonkey-server.html). In July 2007 a Hamburg court [ordered one operator offline](https://torrentfreak.com/music-industry-gains-hollow-victory-over-edonkey-site/) while illegal files were listed there. That September, [seven more German servers closed](https://www.infoworld.com/article/2316270/shutdown-of-edonkey-file-sharing-servers-may-be-short-lived.html) under injunctions.
* **Fake servers.** They [logged users, returned junk and hid real files](https://torrentfreak.com/protect-yourself-from-edonkey-spy-servers/), and default settings added them automatically.
* **Pressure on the company.** MetaMachine, which made the original eDonkey, [settled for $30 million](https://www.computerworld.com/article/1645384/edonkey-settles-music-industry-suits-for-30m.html) in September 2006. Its proprietary Overnet used a serverless index but [ended that month too](https://www.eurecom.edu/publication/2308/download/ce-steinmo-071026.pdf), after legal action. The open-source eMule had [a community release in August 2026](https://github.com/irwir/eMule/releases).

## RetroShare

* **Search.** There is no server. Requests pass from friend to friend, [normally up to six steps](https://github.com/RetroShare/libretroshare/blob/1752e1865995a48e4f1b0ac13a0654d3d87860e0/src/turtle/p3turtle.h#L157). You must first [exchange certificates with someone](https://retroshare.cc/). A new user starts with [an empty app](https://retrosharedocs.readthedocs.io/en/latest/user-guide/first-steps/).
* **Offline.** Friends' computers [hold encrypted mail](https://retroshare.cc/), but only [for 15 days](https://github.com/RetroShare/libretroshare/blob/1752e1865995a48e4f1b0ac13a0654d3d87860e0/src/gxstrans/p3gxstrans.h#L164) before the sender must resend. Forums stay readable offline, and posts are kept for [about a year by default](https://github.com/RetroShare/libretroshare/blob/1752e1865995a48e4f1b0ac13a0654d3d87860e0/src/gxs/rsgxs.h#L37). The app can [start in the tray](https://retrosharedocs.readthedocs.io/en/latest/user-guide/settings/). We found no ratio or credit system.
* **Sharing.** Each folder can be [browsable by all friends or some, or reachable anonymously](https://retrosharedocs.readthedocs.io/en/latest/user-guide/settings/). There are chat rooms, forums and channels.
* **Privacy.** Only direct friends [learn your IP address](https://retroshare.cc/). Tor or I2P can hide it from them too. In return, your computer forwards strangers' traffic.
* **Pressure.** On September 24, 2012, [a Hamburg court](https://www.ra-plutte.de/lg-hamburg-haftung-fuer-urheberrechtsverletzungen-ueber-retroshare/) (308 O 319/12) held a user responsible for what others sent through their connection. The user [did not know about the song](https://torrentfreak.com/anonymous-file-sharing-ruled-illegal-by-german-court-121123/) and had accepted the monitoring firm as a friend. The latest [GitHub release](https://github.com/RetroShare/RetroShare/releases) is from November 2023.

## Direct Connect

* **Search.** Each [hub](https://dcplusplus.sourceforge.io/webhelp/get_started.html) is a separate server with its own rules, search and chat. If it closes, others carry on. People find them through hub lists, a second weak point.
* **Offline.** Leaving a hub removes your files from it. DC++ can also [close the uploads of people who leave](https://dcplusplus.sourceforge.io/webhelp/settings_sharing.html).
* **Sharing.** [Most hubs](https://dcplusplus.sourceforge.io/webhelp/get_started.html) restrict what you must share, often [a minimum amount and minimum slots](https://dcplusplus.sourceforge.io/webhelp/window_public_hubs.html). The etiquette page asks people [not to share their Windows folder](https://dcplusplus.sourceforge.io/webhelp/netiquette.html). Full file lists download [without using a slot](https://dcplusplus.sourceforge.io/webhelp/settings_sharing.html).
* **Privacy.** The user list shows [each person's IP address and share size](https://dcplusplus.sourceforge.io/webhelp/window_hub.html). Hubs can [read private messages](https://dcplusplus.sourceforge.io/webhelp/window_pm.html) unless both people open a direct encrypted channel, which only encrypted ADC hubs allow.
* **Pressure.** The FBI's Operation Digital Gridlock, announced August 25, 2004, targeted [five Direct Connect networks](https://www.justice.gov/archive/criminal/cybercrime/press-releases/2005/trowbridgePlea.htm). [Four people pleaded guilty](https://www.justice.gov/archive/opa/pr/2005/May/05_crm_297.htm) by May 2005. Prosecutors stressed that members had to share large amounts. Italian police [closed Discotequezone](https://torrentfreak.com/directconnect-hub-shutdown-by-police/) in 2007. Two Finnish operators got [suspended sentences and an €800,000 bill](https://torrentfreak.com/file-sharing-operators-hit-with-big-fines-jail-sentences-110121/) in 2011.
* **Abuse.** Malicious hubs [sent users' apps to connect to a victim's address](https://dcpp.wordpress.com/2007/05/22/denying-distributed-attacks/). The DC++ blog blamed this for losing the project's own site.

## What to copy

Our conclusions, for the plan in the [roadmap](../roadmap.md).

1. **Keep search on the reader's device.** Soulseek's server, eD2k's servers and Kad's neighbours all saw searches. Signed lists already avoid this.
2. **Let others carry a profile while its owner is away.** RetroShare keeps posts for a year. Kad forgets within a day. Indexers and followers should keep signed copies of profiles and lists for weeks, and show when each was last updated.
3. **Plan for short visits.** On eMule, median sessions were 75 to 155 minutes and most people shared nothing. Keep the archive.org fallback, and find a few keepers who stay on all day.
4. **Ask once about running in the background.** On first close, offer Quit or Keep sharing, as Nicotine+ does. Show a menu bar icon with what is being shared. Leave starting at login off, and let the Mac sleep.
5. **Use small, fair limits.** Start near three uploads, take turns between people and show the place in line.
6. **Thank people, don't score them.** Soulseek chose a message over a ban. eMule's credit stays between two people, so there is no public ranking to game.
7. **Set visibility per shelf, private by default.** eMule refuses browsing and RetroShare sets it per folder. Show exactly what a public shelf reveals before it goes out.
8. **Keep the code and formats open.** eMule survived the company. Overnet did not.

## What to avoid

1. **One server for names, search, chat or finding people.** Soulseek can reuse a name after a month. Give the browser trackers, the account service and the first community at least two independent operators each.
2. **Lists that grow by themselves.** eD2k's fake servers arrived this way. Let the reader choose every indexer, community and tracker, and show its key.
3. **Minimum shares.** On Direct Connect they invited junk, and prosecutors cited them. Downloading must never depend on sharing.
4. **Carrying strangers' files unknowingly.** The Hamburg order is the warning. The background node should serve only what its owner picked and list all of it. Helping others connect should be a separate choice.
5. **Joining a name to an address.** Soulseek lets anyone do it. A public shelf plus a BitTorrent peer list could do the same here. Never put addresses or live status in a profile, and warn before publishing a shelf of seeded books.
6. **Trusting addresses in other people's data.** Direct Connect apps became an attack tool. Ignore hosts named in catalogues, and limit repeated connection attempts.
7. **Letting one payment company hold the project up.** Finding, reading and sharing should work if passes can't be sold.

## Where the evidence is weak

* **Old numbers.** Session and sharing figures are from 2003 to 2008, mostly about large video files. Books download faster, so visits may be shorter.
* **Not peer reviewed.** The Kad spying paper says so itself. The Soulseek protocol document is reverse engineered, and the server is closed.
* **Interested parties.** The Razorback2 account is the film industry's own. The Soulseek operators' account of the French case is [a 2008 forum post](https://web.archive.org/web/20110726194425/http://forums.slsknet.org/ipb/index.php?showtopic=18639&st=40).
* **One news source each.** The Finnish and Italian cases, the July 2007 Hamburg injunction and the fake server account rest on TorrentFreak.
* **Law.** The RetroShare order is a 2012 decision we read through a law firm and a news report. We did not check whether it still reflects German law.
* **Motives.** We found features meant to keep people online, but no study showing which one worked.
