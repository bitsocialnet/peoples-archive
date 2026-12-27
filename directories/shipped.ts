// Shipped offline copy of the People's Archive BSIP-19 directory namespace and
// Curator Pass (CPASS) BSIP-18 voting configuration.
//
// Rankings are designed to live in `bitsocialnet/lists` under `peoples-archive-directories/`,
// and a copy ships inside the app so slots still resolve when GitHub is unreachable.
import type { DirectoryDefaultsFile, DirectorySnapshot } from './format.ts';
import type { CriteriaManifest } from './voting.ts';

export const NAMESPACE = 'peoples-archive';
export const DEFAULT_DIRECTORY_BASE = 'https://raw.githubusercontent.com/bitsocialnet/lists/master/peoples-archive-directories/';

// People's Archive Curator Pass (research/proposals.md).
// Set `contract` once Tom deploys the MintPass ERC-5192 contract.
export const CURATOR_PASS = {
  name: "People's Archive Curator Pass",
  symbol: 'CPASS',
  annualUsd: 30,
  threeYearUsd: 60,
  chainId: 1,
  chainName: 'Ethereum',
  // Unset until MintPass deployment is approved and live.
  contract: '',
  docsUrl: 'https://github.com/bitsocialnet/mintpass',
} as const;

const SHIPPED_AT = 1798329600; // 2026-12-27T00:00:00Z

export const shippedDefaults: DirectoryDefaultsFile = {
  schemaVersion: 1,
  revision: 1,
  title: 'People’s Archive Directory Defaults',
  description:
    'BSIP-19 directory slots for People’s Archive. Each slot merges book lists from its top three ranked communities while opening the #1 winner for discussions.',
  createdAt: SHIPPED_AT,
  updatedAt: SHIPPED_AT,
  directories: {
    books: {
      directoryCode: 'books',
      title: '/books/ - Books & Literature',
      description: 'General books, classic literature, public-domain editions, and multi-subject library catalogues.',
      tags: ['books', 'literature', 'public-domain', 'ebooks'],
      features: { uiType: 'books', safeForWork: true },
      rules: [
        'Post signed peoples-archive/index/2 book lists or discussions linked to specific editions.',
        'Declare accurate publication years, language codes, and redistribution rights.',
        'Respect withdrawals and report misdated or broken listings cleanly.',
      ],
    },
    textbooks: {
      directoryCode: 'textbooks',
      title: '/textbooks/ - Textbooks & Courses',
      description: 'Open textbooks, university course materials, OpenStax editions, and educational collections.',
      tags: ['textbooks', 'education', 'openstax', 'courses'],
      features: { uiType: 'books', safeForWork: true },
      rules: ['Focus on open-access textbooks, syllabi, and educational works.', 'Keep edition numbers and errata clearly noted in discussions.'],
    },
    papers: {
      directoryCode: 'papers',
      title: '/papers/ - Academic Papers & Preprints',
      description: 'Open-access scholarly papers, arXiv preprints, OpenAlex open-access shards, and research archives.',
      tags: ['papers', 'preprints', 'arxiv', 'openalex', 'science'],
      features: { uiType: 'books', safeForWork: true },
      rules: ['Include DOIs or canonical preprint identifiers whenever available.', 'Distinguish preprints from peer-reviewed versions of record.'],
    },
    comics: {
      directoryCode: 'comics',
      title: '/comics/ - Comics, Zines & Periodicals',
      description: 'Public-domain comics, newspaper strips, independent zines, and illustrated periodicals in CBZ/CBR/PDF.',
      tags: ['comics', 'zines', 'periodicals', 'illustrated'],
      features: { uiType: 'books', safeForWork: true },
      rules: ['List volume and issue numbers consistently so editions group cleanly.', 'State scan provenance and missing pages in edition discussions.'],
    },
    reference: {
      directoryCode: 'reference',
      title: '/reference/ - Reference & Manuals',
      description: 'Dictionaries, encyclopedias, technical manuals, historical primary sources, and offline reference works.',
      tags: ['reference', 'manuals', 'dictionaries', 'history'],
      features: { uiType: 'books', safeForWork: true },
      rules: ['Provide exact edition dates and language tags for reference volumes.', 'Prefer verifiable open formats (EPUB, PDF, plain text, DjVu).'],
    },
  },
};

// Bootstrapping snapshots shipped with the app. Candidates are populated once the first
// public communities are approved and listed in `bitsocialnet/lists` (or via a custom directory source).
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

// Build the BSIP-18 voting criteria manifest for People's Archive directories given a deployed CPASS contract.
export function buildCriteriaManifest(contractAddress: string, chainId: number = CURATOR_PASS.chainId, testSuffix = false): CriteriaManifest {
  return {
    name: testSuffix ? "People's Archive directories vote (test)" : "People's Archive directories vote",
    description: 'One BSIP-18 contest per People’s Archive directory slot, gated on the People’s Archive Curator Pass (CPASS) with one vote per holder.',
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
