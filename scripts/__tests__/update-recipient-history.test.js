import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';

it('keeps the recipient history current with the published names and causes', () => {
  const script = resolve(fileURLToPath(import.meta.url), '../../update-recipient-history.js');
  execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' });
});
