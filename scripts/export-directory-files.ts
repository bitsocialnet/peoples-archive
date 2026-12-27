// Export ready-to-PR BSIP-19 Format 1 directory files and BSIP-18 CPASS voting
// criteria manifest for `bitsocialnet/lists`.
//
//   corepack yarn directories:export <out-folder> [--contract 0x...] [--chain-id 1] [--test]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CURATOR_PASS, NAMESPACE, buildCriteriaManifest, shippedDefaults, shippedSnapshots } from '../directories/shipped.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    contract: { type: 'string', default: CURATOR_PASS.contract },
    'chain-id': { type: 'string', default: String(CURATOR_PASS.chainId) },
    test: { type: 'boolean', default: false },
  },
});

const outRoot = resolve(positionals[0] ?? 'local/directories-export');
const dirFolder = join(outRoot, `${NAMESPACE}-directories`);
mkdirSync(dirFolder, { recursive: true });
writeFileSync(join(dirFolder, `${NAMESPACE}-directories-defaults.json`), JSON.stringify(shippedDefaults, null, 2) + '\n');
for (const [code, snap] of Object.entries(shippedSnapshots)) {
  writeFileSync(join(dirFolder, `${NAMESPACE}-${code}-directory.json`), JSON.stringify(snap, null, 2) + '\n');
}
const contract = values.contract || '0x0000000000000000000000000000000000000000';
const chainId = Number(values['chain-id']) || CURATOR_PASS.chainId;
const criteria = buildCriteriaManifest(contract, chainId, values.test);
writeFileSync(join(outRoot, `${NAMESPACE}-directory-criteria.jsonc`), JSON.stringify(criteria, null, 2) + '\n');
process.stdout.write(`Wrote BSIP-19 files for ${Object.keys(shippedSnapshots).length} slots and BSIP-18 criteria manifest to ${outRoot}\n`);
