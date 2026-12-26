# A name for the browser

**Shelfmesh** is my pick for the experiment. “Search many libraries. Keep the catalogue.” It says what is distributed, fits beside ModelSwarm, and makes sense when someone asks “Which shelves do you follow?” Its weakness is that *mesh* sounds technical and *shelf* suggests books first. I'd accept that for a desktop product for readers. Test whether a reader can spell it after hearing it once.

| Candidate | What it communicates | Decision |
|---|---|---|
| Alexandria | Civilization-scale preservation. Easy to remember. | Strongest metaphor, worst collision. [Alexandria.io](https://alexandria.io/) is already building a decentralized index of knowledge. [AlexandriaILS](https://alexandriails.github.io/Alexandria/) also occupies library software. Search for “Alexandria decentralized library”, not just the city name. |
| People’s Archive | A public-interest institution with stewards. | Best of the three if this becomes a preservation collective. [DC Public Library](https://dclibrary.libanswers.com/peoplesarchive/faq/429915) already uses the name. The possessive and hyphen complicate word of mouth. |
| Our Archive | Intimate and collective. | Better as the name of a shared shelf. Hard to distinguish from an archive page on any website. |
| Shelfmesh | A network of collections a reader can keep and combine. | Working name only. A preliminary exact-name search surfaced no obvious same-purpose project. No trademark clearance or DNS availability claim. |

Archive implies someone takes custody. If nobody here holds a copy of the books, “archive” creates a support promise we can't keep. No brand choice changes responsibility for product decisions.

## A desktop launch needs zero domain purchases

I read the Ethereum registry used by [Bitsocial Names](https://chain.bitsocial.net/names) with no wallet. At block [26,714,052](https://etherscan.io/block/26714052), December 26, 2026 at 10:52:59 UTC, [the contract](https://etherscan.io/address/0x85085e9074542F7608D6B54F1151448f0f54b011#readContract) returned `isAvailable(label, 0) = true` for all five labels.

```text
shelfmesh.bso     alexandria.bso     peoples-archive.bso
peoplesarchive.bso                   ourarchive.bso
```

All had empty records, zero premium and a base fee of 0.0005 ETH each, plus gas. The registration period in [NameNFT.sol](https://github.com/bitsocialnet/bso-names/blob/2caf846a879848a15cdb51a7c92760e41e321775/src/NameNFT.sol#L85) is 365 days. The opening time had passed and sunsetAt was zero. This was an observation, with no reservation, purchase or guarantee of later availability. The [site lookup](https://github.com/bitsocialnet/bitsocial-chain/blob/679037efa9d2c7b45a5fecc12ce65daefad801b4/site/src/lib/names/registry.ts#L243-L295) uses the namehash of the full .bso name and checks the record and premium at one block.

1. Prove the offline desktop loop. Distribute nothing publicly until there is a good reason.
2. Pick one name after testing it with readers. For a web presence, pin a signed static build in more than one place, record the CID alongside the release, and have the active name owner set its contenthash. [BSIP-21](https://github.com/bitsocialnet/BSIPs/blob/4992876d6f8176e996a3c56085b389880c0d0561/BSIPS/bsip-21.md) describes the draft convention. [The owner check](https://github.com/bitsocialnet/bso-names/blob/2caf846a879848a15cdb51a7c92760e41e321775/src/NameNFT.sol#L553-L563) matters.
3. A possible address is `shelfmesh.bso.limo`. Keep the CID independently usable. A name locates a version, a gateway serves it, and someone must retain it. None is a prerequisite for an installed reader to launch. Browser storage belongs to an origin, so provide export before inviting readers to change gateways.
