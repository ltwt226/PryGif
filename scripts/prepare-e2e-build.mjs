// Builds the E2E variant of the extension (PRYGIF_E2E=1) and copies the test
// bridge page into the output. The bridge is never part of a production build.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = path.join(root, '.output', 'chrome-mv3');
const bridgeFiles = ['bridge.html', 'bridge.js'];

const command = process.platform === 'win32' ? 'npm.cmd run build' : 'npm run build';
const result = spawnSync(command, {
  cwd: root,
  env: { ...process.env, PRYGIF_E2E: '1' },
  stdio: 'inherit',
  shell: true,
});

if (result.error) {
  console.error(`prepare-e2e-build: failed to start the build: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  console.error(`prepare-e2e-build: build failed with exit code ${result.status ?? 'unknown'}`);
  process.exit(result.status ?? 1);
}

if (!existsSync(outputDir)) {
  console.error(`prepare-e2e-build: build output directory not found: ${outputDir}`);
  process.exit(1);
}
mkdirSync(outputDir, { recursive: true });
for (const file of bridgeFiles) {
  copyFileSync(path.join(root, 'tests', 'e2e', file), path.join(outputDir, file));
}

console.log(`prepare-e2e-build: copied ${bridgeFiles.join(', ')} into ${outputDir}`);
