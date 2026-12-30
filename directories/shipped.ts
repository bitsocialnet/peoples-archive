// Shipped offline copy of the People's Archive BSIP-19 forum sections and
// Curator Pass (CPASS) BSIP-18 voting configuration.
//
// No central server or repository is required: sections work offline and resolve live
// via BSIP-18 pubsub voting once CPASS is deployed, or from any user-added
// BSIP-19 HTTPS source or Bitsocial community snapshot.
import type { DirectoryDefaultsFile, DirectorySnapshot } from './format.ts';
import type { CriteriaManifest } from './voting.ts';

export const NAMESPACE = 'peoples-archive';

export type CuratorPass = {
  name: string;
  symbol: string;
  annualUsd: number;
  threeYearUsd: number;
  chainId: number;
  contract: string;
  payout: string;
  rpcUrl: string;
  docsUrl: string;
};

// People's Archive Curator Pass (research/proposals.md).
// Set `contract` once Tom deploys the MintPass ERC-5192 contract. That puts the pass on sale.
export const CURATOR_PASS: CuratorPass = {
  name: "People's Archive Curator Pass",
  symbol: 'CPASS',
  annualUsd: 30,
  threeYearUsd: 60,
  chainId: 1,
  // Unset until MintPass deployment is approved and live.
  contract: '',
  // The Safe that Tom and Rinse control. The app names them only while the contract pays this address.
  payout: '0x442A54b2AFEe1db441Df5aA825059d663c96AA6E',
  rpcUrl: 'https://ethereum-rpc.publicnode.com',
  docsUrl: 'https://github.com/bitsocialnet/mintpass',
};
const chainNames: Record<number, string> = { 1: 'Ethereum', 8453: 'Base', 84532: 'Base Sepolia', 11155111: 'Sepolia' };
export const chainName = (id: number): string => chainNames[id] ?? `Chain ${id}`;

const SHIPPED_AT = 1798502400; // 2026-12-29T00:00:00Z

export const shippedDefaults: DirectoryDefaultsFile = {
  schemaVersion: 1,
  revision: 2,
  title: 'People’s Archive Forum Sections',
  description:
    'BSIP-19 sections for People’s Archive. Independent Bitsocial communities compete for each section without a global administrator; the top three feed Sources while the leading community anchors discussions.',
  createdAt: SHIPPED_AT,
  updatedAt: SHIPPED_AT,
  directories: {
    books: {
      directoryCode: 'books',
      title: '/books/ - Books & Literature',
      description: 'Books, textbooks, manuals, literature, edition notes, and public-domain catalogues.',
      tags: ['books', 'literature', 'textbooks', 'ebooks'],
      features: { group: 'media', kind: 'book', suggestedFlairs: ['Edition', 'Discussion', 'Source', 'Correction', 'Request'], safeForWork: true },
      rules: [
        'Share verified sources, reading discussions, and edition corrections linked to specific works when possible.',
        'Declare accurate publication years, language codes, and redistribution rights.',
        'Report misdated, corrupted, or broken listings clearly.',
      ],
    },
    research: {
      directoryCode: 'research',
      title: '/research/ - Papers & Research',
      description: 'Scholarly papers, preprints, open-access journals, theses, and scientific datasets.',
      tags: ['papers', 'preprints', 'research', 'science', 'doi'],
      features: { group: 'media', kind: 'paper', suggestedFlairs: ['Paper', 'Preprint', 'Dataset', 'Correction', 'Request'], safeForWork: true },
      rules: ['Include DOIs or canonical preprint identifiers whenever available.', 'Distinguish preprints from peer-reviewed versions of record.'],
    },
    music: {
      directoryCode: 'music',
      title: '/music/ - Music & Audio',
      description: 'Recordings, albums, concerts, oral history, lectures, and public-domain audiobooks.',
      tags: ['music', 'audio', 'audiobooks', 'recordings'],
      features: { group: 'media', kind: 'audio', suggestedFlairs: ['Recording', 'Audiobook', 'Oral history', 'Seed', 'Request'], safeForWork: true },
      rules: ['Note recording dates, performers, and audio formats accurately.', 'Prefer lossless or well-documented open audio formats for long-term archiving.'],
    },
    film: {
      directoryCode: 'film',
      title: '/film/ - Film & Video',
      description: 'Films, documentaries, newsreels, recorded lectures, and archival moving images.',
      tags: ['film', 'video', 'documentaries', 'lectures'],
      features: { group: 'media', kind: 'video', suggestedFlairs: ['Film', 'Documentary', 'Lecture', 'Seed', 'Request'], safeForWork: true },
      rules: [
        'State release year, language, and whether subtitles or transcripts are included.',
        'Keep restoration and transfer notes clearly documented in edition discussions.',
      ],
    },
    images: {
      directoryCode: 'images',
      title: '/images/ - Comics, Art & Images',
      description: 'Comics, zines, periodicals, maps, historical scans, photography, and artwork.',
      tags: ['comics', 'zines', 'art', 'maps', 'scans'],
      features: { group: 'media', kind: 'image', suggestedFlairs: ['Comics', 'Zine', 'Scan', 'Map', 'Request'], safeForWork: true },
      rules: ['List volume, issue, and page details consistently so series group cleanly.', 'Note scan provenance, resolution, or missing pages in thread discussions.'],
    },
    software: {
      directoryCode: 'software',
      title: '/software/ - Software & Data',
      description: 'Historical software, open datasets, technical manuals, reference dumps, and tools.',
      tags: ['software', 'datasets', 'manuals', 'reference'],
      features: { group: 'media', kind: 'software', suggestedFlairs: ['Software', 'Dataset', 'Manual', 'Mirror', 'Request'], safeForWork: true },
      rules: ['Include verifiable checksums, platform notes, and source code links where available.', 'Never bundle undisclosed executables or tampered installers.'],
    },
    sources: {
      directoryCode: 'sources',
      title: '/sources/ - Sources & Catalogues',
      description: 'Announce new catalogues, release updates, static mirrors, and source handoffs.',
      tags: ['sources', 'catalogues', 'mirrors', 'releases'],
      features: { group: 'mission', suggestedFlairs: ['New source', 'Update', 'Mirror', 'Takeover', 'Question'], safeForWork: true },
      rules: ['Publish signed catalogue announcements with accurate item counts and verifiable checksums.', 'Document mirror locations and update schedules clearly.'],
    },
    preservation: {
      directoryCode: 'preservation',
      title: '/preservation/ - Preservation & Seeding',
      description: 'Coordinate backups, rescue endangered swarms, organize storage, and share archiving guides.',
      tags: ['preservation', 'seeding', 'backups', 'bittorrent'],
      features: { group: 'mission', suggestedFlairs: ['Endangered', 'Seeding', 'Backup', 'Guide', 'Storage'], safeForWork: true },
      rules: [
        'Share concrete torrent health, storage needs, and verification hashes so volunteers can act immediately.',
        'Keep guides practical, reproducible, and free of paid-membership scams.',
      ],
    },
    requests: {
      directoryCode: 'requests',
      title: '/requests/ - Requests & Bounties',
      description: 'Ask for hard-to-find works, identify missing editions, and mark fulfilled finds.',
      tags: ['requests', 'bounties', 'missing', 'editions'],
      features: { group: 'mission', suggestedFlairs: ['Book', 'Paper', 'Media', 'Found', 'Bounty'], safeForWork: true },
      rules: [
        'Give exact title, author, year, language, and identifiers (ISBN, DOI, OCLC) when requesting a work.',
        'Reply with verified links or Sources once a work is found.',
      ],
    },
    meta: {
      directoryCode: 'meta',
      title: '/meta/ - Meta & Governance',
      description: 'Discuss the People’s Archive app, forum sections, voting rules, and long-term direction.',
      tags: ['meta', 'governance', 'client', 'roadmap'],
      features: { group: 'mission', suggestedFlairs: ['Proposal', 'Section', 'Client', 'Bug', 'Idea'], safeForWork: true },
      rules: [
        'Keep proposals concrete and grounded in how readers and archivists actually use the software.',
        'No global moderator speaks for everyone — argue on merits and let communities compete.',
      ],
    },
  },
};

// Bootstrapping snapshots shipped with the app. Candidates are populated once the first
// public communities are approved and listed (or via a custom section source).
export const shippedSnapshots: Record<string, DirectorySnapshot> = Object.fromEntries(
  Object.values(shippedDefaults.directories).map((def) => [
    def.directoryCode,
    {
      schemaVersion: 1,
      revision: 1,
      directoryCode: def.directoryCode,
      description: def.description,
      tags: def.tags,
      rules: def.rules,
      createdAt: SHIPPED_AT,
      updatedAt: SHIPPED_AT,
      communities: [],
    } satisfies DirectorySnapshot,
  ]),
);

// Build the BSIP-18 voting criteria manifest for People's Archive sections given a deployed CPASS contract.
export function buildCriteriaManifest(contractAddress: string, chainId: number = CURATOR_PASS.chainId, testSuffix = false): CriteriaManifest {
  return {
    name: testSuffix ? "People's Archive directories vote (test)" : "People's Archive directories vote",
    description: 'One BSIP-18 contest per People’s Archive forum section, gated on the People’s Archive Curator Pass (CPASS) with one vote per holder.',
    defaults: {
      voteSchema: { min: 1, max: 1 },
      maxVotesPerAddress: 1,
      bucketChainId: chainId,
      blocksPerBucket: chainId === 1 ? 7200 : 18000,
      voteExpiryBuckets: 30,
      gate: {
        rule: {
          type: 'erc5192-min-balance',
          contract: contractAddress,
          min: 1,
        },
      },
      weight: {
        type: 'constant',
        value: 1,
      },
      requires: {
        rules: ['erc5192-min-balance', 'constant'],
      },
    },
    contests: Object.values(shippedDefaults.directories).map((def) => ({
      name: `${def.title}${testSuffix ? ' (test)' : ''}`,
      contestId: testSuffix ? `${NAMESPACE}-dir-${def.directoryCode}-vote-test-1` : `${NAMESPACE}-dir-${def.directoryCode}-vote-1`,
    })),
  };
}
