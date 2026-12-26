# A Bitsocial client for exact sources

**Proposed first release.** Find the edition you need, see who cited it and inspect conflicting evidence. Let another reader bring the same sources into a different app. The [offline example](../cross-app/index.html) and [network experiment](cross-app.md) test pieces of this. Neither is a shippable client under the [draft definition](https://github.com/bitsocialnet/BSIPs/blob/4992876d6f8176e996a3c56085b389880c0d0561/BSIPS/bsip-23.md#describing-a-program).

## First user experience

1. **Find a work.** Search locally by title, author or identifier, paste a source link or open a Bitsocial community. Choose external indexes explicitly. Keep the last working local catalogue available when a provider disappears. The [catalogue study](../study/index.html) demonstrates only the local search part.
2. **Choose a source.** Show the translation, editor, publication year, language and format where known. Distinguish the original date from the digitization date. Keep conflicting links separate until someone can justify joining them. Give an unresolved item a usable URL and a reason.
3. **Inspect citations.** On an edition, show direct citations and relevant replies even when the discussion started under another edition. Preserve the thread and the specific text. A response to an 1818 post may cite 1831. Let readers hide one group, show a chronological view or inspect the original record. Avoid sending the user’s reading list to a ranking service.
4. **Open an available copy.** Report who last checked it, when and whether this device actually verified the selected bytes. A record, an announced location, a remote success and a local open are four distinct outcomes. Keep private notes and bookmarks local. Do not fetch, retain or redistribute a book when someone merely opens a result.
5. **Return the value to other apps.** Offer a plain citation with an external source URL and an optional link to the original thread. Someone using Seedit can reply as usual. An encyclopedia editor can cite the same source. A receiving app can display the citation without contacting People’s Archive. A future return link from that app could open related evidence beside its own content.

## What travels

Start with readable links. No new wire type, app hostname, account or registration is necessary for the first producer. Use an adapter per source. Keep a portable, reproducible mapping separate from the source records. Keep editorial decisions separate again.

| Question | Identity and evidence |
|---|---|
| Which work or translation? | Work, language and responsible contributors. “Jowett’s translation” can identify a translation while leaving the exact copy unresolved. |
| Which edition or record? | Source namespace and record ID, plus source revision when available. Preserve the original URL. An ISBN, DOI or URL supports a lookup. It need not commit to a particular download. |
| Which file or passage? | Exact digest and byte length, optional IPFS CID or torrent locator, and a selector meaningful for that version. A line number is specific to one text. Page, chapter or time ranges require their own context. |
| Who said what? | Original signed publication bytes, CID, community key, root and parent IDs. Cite a signed editorial index and revision for Infinipedia. Preserve attribution when crossposting. A repeated CID adds no support. |
| What did the community decide? | Verify the appropriate update separately. Track edits, removal, moderation, provenance and last check. Mark unavailable current state explicitly. Older records can establish past claims, subject to local retention and display policy. |
| Who accepts a correction? | A chosen curator issues a separately signed decision referring to the original claim and the source version. Keep competing decisions and explicit supersession. Losing a curator need not force a global fork choice. |

For a concrete example see the [four Indexer originals](../cross-app/example/indexer.json). The 5chan reply’s signed parent points to the 1818 thread. Its signed body contains a URL for Gutenberg #42324. Joining it to the retained catalogue supplies 1831. The source selection and hand-checked year remain independently auditable. The public record does not attest that 5chan created it. The lab log establishes which client was used.

Three separations matter for real collections.

- **Source references versus storage.** Derive an expiring search index from retained metadata. Export simple rows, source mappings, original record IDs and verification material. Use existing [OPDS](https://specs.opds.io/opds-2.0) where a reader expects a catalogue. Evaluate [Web Annotation](https://www.w3.org/TR/annotation-model/) for versioned passages. Neither of these integrations is claimed for the discussion replay.
- **Discovery versus authority.** A new mention, payee, list winner, trending thread or frequent source is a lead. It never silently changes the approved catalogue or chooses a successor. Readers can pin an edition, accept a change from one curator for this subject, or keep the prior decision. See the [earlier signed handoff](handoff.md).
- **Persistence versus consent.** No profile inference for aliases. Keep private notes, subscriptions, key material, account backups and reading progress out of public exports. A real index needs moderation refresh, scoped access, limits on nested fetches, deduplication, notice handling, removals and honest stale results. A trusted offline capture of scripted public test messages is a narrower case.

## Release test against BSIP-23

Build the first UI as a **read-only, keyless, general client** with an optional library view. This is a design choice. General viewing matters because an unrelated community can be the source of a vital reply. Reuse an existing discussion renderer where possible. Filtering the library to recognized citations is fine only if the underlying community remains readable in the general view.

Run [BSIP-23](https://github.com/bitsocialnet/BSIPs/blob/4992876d6f8176e996a3c56085b389880c0d0561/BSIPS/bsip-23.md#checking-a-client) against each delivered build, with reachability confirmed independently on the same transport and endpoints. Use fresh unfunded disposable identities only if a step needs them.

| Check | Acceptance condition | Current evidence |
|---|---|---|
| Open an unlisted community | Enter or follow any key address or valid name under each supported suffix. Test two unlisted hosts. Render title, content, link, gallery, author, timestamp, available replies and required crosspost attribution. Keep rendering ordinary posts without citations. | The lab retrieved two by key and Forum displayed their discussions. The replay has a fixed input, no arbitrary opener and no general renderer. |
| Publish where supported | A read-only release skips this. If writing is added, allow posts and replies in every accepting community of its kind through its own challenge flow. Never attempt publishing to a feed-only profile. | The other apps published. No People’s Archive composer was tested. |
| Control keys | A client with no author key skips this. If it holds a key, support local custody, documented bare-key import and export in both directions. Check the same author through another client. Backups must be optional and protected as specified. | The [key test](../cross-app/identity.mjs) demonstrates format compatibility only. |
| Replace endpoints | A thin client must accept a conforming reachable user node with authentication. Replace other shipped gateways, IPFS RPCs, routers, pubsub and chain providers through the UI. Confirm requested changes. Repeat reading and any applicable publishing. Make indexers and ranking similarly replaceable. | Harness-provisioned test RPCs do not satisfy this UI requirement. |
| Disclose blocks and scope | Distinguish blocked, unreachable, stale and unsupported. A default list or directory cannot be an allowlist. A future specialized mode must publish criteria based on community records that any operator can meet. | No block-policy or specialized-client checks yet. |

The [BSIP-23](https://github.com/bitsocialnet/BSIPs/blob/4992876d6f8176e996a3c56085b389880c0d0561/BSIPS/bsip-23.md#listing) project listing rule is conditional on Living status. Publish dated results for the actual build if and when seeking a listing. Passing a small set of checks cannot establish universal compatibility.

## What to implement first

The [third group test](cross-app.md#could-a-new-group-continue-after-both-original-groups-disappeared) showed that an independent tool can take the selected reply back into an ordinary app. The next step is letting someone using that app **discover** the evidence from a source they already have open. A simple action such as “Who cited this edition?” beside an existing book link could open the matching notes, the original thread where available and a choice of communities. Index the source URL in the embedded record and the digest in the answer separately. Count an embedded copy of the same CID once. Give the user a deliberate choice before sharing evidence into another group.

Test that action with fresh contributions and real correction, edit and removal handling. Avoid a chain dependency, dedicated book host, custom index engine, global identity score or separate acquisition infrastructure until the [field comparison](field-study.md) justifies it.
