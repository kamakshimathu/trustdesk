import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const remote = 'https://github.com/airtribe-projects/trustdesk-capstone.git';
const revision = '01adf207f691c9e54587057ca77371ead90a082e';
const directory = fileURLToPath(
  new URL('../.reference/airtribe', import.meta.url),
);

function git(...args) {
  const response = spawnSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (response.error || response.status !== 0)
    throw new Error('Reference Git command failed.');
  return response.stdout.trim();
}

if (!existsSync(directory)) {
  const parent = dirname(directory);
  mkdirSync(parent, { recursive: true });
  const staging = mkdtempSync(join(parent, 'airtribe-download-'));
  try {
    git('-C', staging, 'init', '--quiet');
    git('-C', staging, 'fetch', '--depth=1', remote, revision);
    git('-C', staging, 'checkout', '--quiet', '--detach', revision);
    renameSync(staging, directory);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
if (
  git('-C', directory, 'rev-parse', 'HEAD') !== revision ||
  git('-C', directory, 'status', '--porcelain', '--untracked-files=all')
) {
  throw new Error(
    'Reference checkout must be clean and at the audited revision.',
  );
}
console.log(
  'Official Airtribe reference is available at the audited revision.',
);
