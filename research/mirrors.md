# A community mirror directory for Bitsocial apps

**Open the submission process. Keep the authority to sign an app release separate.** This is a proposal for a reusable feature on the Projects page. There are no changes to bitsocial-about or to any BSIP.

## What the checkmark means today

I traced the exact tooltip in bitsocial-about at [4970580](https://github.com/bitsocialnet/bitsocial-about/tree/49705806e86ccee7e91010d18dc384d7a9323278). This describes that checkout.

* [AppMirrorLinkCta](https://github.com/bitsocialnet/bitsocial-about/blob/49705806e86ccee7e91010d18dc384d7a9323278/src/components/app-mirror-link-cta.tsx#L73-L118) distinguishes a simpler hash check from signed-release verification. [The per-app data](https://github.com/bitsocialnet/bitsocial-about/blob/49705806e86ccee7e91010d18dc384d7a9323278/src/lib/apps-data.ts#L650-L852) selects the stronger path on specific links for 5chan, Seedit and BitBones. Coverage varies by link.
* [The browser](https://github.com/bitsocialnet/bitsocial-about/blob/49705806e86ccee7e91010d18dc384d7a9323278/src/lib/release-integrity.ts#L61-L113) checks the expected key ID, manifest digest, ECDSA signature and app. It [compares runtime file paths, sizes and SHA-256 values](https://github.com/bitsocialnet/bitsocial-about/blob/49705806e86ccee7e91010d18dc384d7a9323278/src/lib/release-integrity.ts#L267-L325) to measurements from the about site's API.
* [That API](https://github.com/bitsocialnet/bitsocial-about/blob/49705806e86ccee7e91010d18dc384d7a9323278/api/release-integrity.ts#L45-L97) knows the GitHub assets and caches successful results. It [restricts destinations](https://github.com/bitsocialnet/bitsocial-about/blob/49705806e86ccee7e91010d18dc384d7a9323278/api/release-integrity.ts#L458-L492) to approved HTTPS origins and root paths and measures selected runtime extensions. A check describes what the measurer saw at a point in time. Later navigation is a separate request.

## How to make it open

1. **Anyone may nominate.** Post a signed comment in a mirror community with app ID, canonical HTTPS origin or IPFS CID, claimed release manifest digest, observation time and expiry. The PKC author is the submitter. No key, executable checker, credentials, query or custom request instructions from the post. Dedupe by app and normalized destination. Let communities challenge, moderate and remove spam. Keep untested entries outside the default launch buttons.
2. **Follow several lists.** A [BSIP-15 list](https://github.com/bitsocialnet/BSIPs/blob/4992876d6f8176e996a3c56085b389880c0d0561/BSIPS/bsip-15.md) can bootstrap mirror communities. [BSIP-19](https://github.com/bitsocialnet/BSIPs/blob/4992876d6f8176e996a3c56085b389880c0d0561/BSIPS/bsip-19.md) can resolve a default community for a directory slot in a proposed namespace. It chooses **one winning community**. We want **many working destinations**. Persist subscriptions by address, and never let a directory election change the release key. Neither draft defines mirror submissions.
3. **Authenticate the release independently.** Use the app's pinned key, app ID and signed runtime manifest. Cache the exact signed pair by digest so relays can carry it when GitHub is down. Multiple copies of a signed manifest prove the same release. A valid older version can still be stale. Remember the newest accepted release, label older ones and handle signed key rotation separately.
4. **Measure safely.** Keep the current server allowlist. Do not turn it into a public URL fetcher. A desktop verifier can check on demand with strict public-destination rules, isolation, no credentials, no redirects, bounded bytes and time. For the web, use opt-in direct checks where CORS permits or independently operated, isolated observers. Never automatically contact every suggested host from a reader's machine. Deny private, local and reserved destinations throughout resolution and connection. Treat unreachable and uncheckable distinctly.
5. **Be precise with badges.** A signed observer report binds observer, target, app, exact manifest digest, runtime measurements, timestamp and expiry. It is an assertion by that observer. “Observed by … at …” differs from “Checked on this device”. Show release age and a separate functional check. Votes order candidates within a class. A thousand votes cannot repair one wrong byte.
6. **For stronger execution guarantees**, fetch and verify the full static package outside its origin, then open those exact bytes in an isolated runtime with a restricted network policy. A conventional HTTPS link cannot promise that. A verified app can still call an unavailable service.

## Smallest trial

Use one app that already signs releases, two independent nomination communities and a local test fixture. Keep the existing official links visible. Expand “Community mirrors” on demand. Start with pasted nominations, then PKC discovery. Demonstrate that losing one community leaves the other navigable and that a signed release can be checked without GitHub once cached.

| Trial | Expected reader-facing outcome |
|---|---|
| Responsive farewell page like Anna's .gl | Host reachable, app unavailable |
| Matching runtime, known test search fails | Release matches, search unavailable |
| Old but correctly signed release | Show matching version and age, never silently downgrade |
| Unknown signer, wrong app, missing file or hash mismatch | No checkmark |
| Browser cannot measure, observer report expired | Unverified with reason and last observation time |
| A directory changes winner | Offer discovery from the new community, preserve pinned sources and keys |

Reuse the distinction between nomination, measurement and authority for library catalogues. A mirror of identical bytes is interchangeable. An indexer with its own selection and corrections is an editorial choice.
