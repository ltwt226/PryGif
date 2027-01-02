// Packages the verified production build and distribution docs/licenses into
// release/prygif-<version>.zip (Chrome) or release/prygif-<version>-firefox.zip
// (Firefox) for a GitHub release.
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isFirefox = process.argv.includes('--firefox');
const buildDir = path.join(root, '.output', isFirefox ? 'firefox-mv2' : 'chrome-mv3');
const buildCommand = isFirefox ? 'npm run build:firefox' : 'npm run build';
const releaseDir = path.join(root, 'release');

const BUNDLED_REPO_FILES = [
  'INSTALL.md',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  'licenses/GPL-2.0.txt',
  'licenses/MIT-ffmpeg-wasm.txt',
  'licenses/MIT-gifsicle-wasm-browser.txt',
  'licenses/MIT-react.txt',
];
const E2E_ARTIFACTS = ['bridge.html', 'bridge.js'];
// Fixed timestamp keeps the archive reproducible for identical inputs.
const ARCHIVE_MTIME = new Date('2027-01-01T00:00:00Z');

function collectBuildFiles(dir, prefix = '', files = {}) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const absolutePath = path.join(dir, entry.name);
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      collectBuildFiles(absolutePath, relativePath, files);
    } else if (entry.isFile()) {
      files[relativePath] = new Uint8Array(readFileSync(absolutePath));
    }
  }
  return files;
}

function main() {
  if (!existsSync(buildDir) || !statSync(buildDir).isDirectory()) {
    throw new Error(`${path.relative(root, buildDir)} is missing; run "${buildCommand}" first`);
  }

  const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  if (typeof version !== 'string' || version.length === 0) {
    throw new Error('package.json has no version');
  }

  const entries = collectBuildFiles(buildDir);
  if (!Object.hasOwn(entries, 'manifest.json')) {
    throw new Error(`build has no manifest.json; run "${buildCommand}" first`);
  }

  let manifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
  } catch (error) {
    throw new Error(`build manifest.json is not valid JSON: ${error.message}`);
  }
  if (manifest.version !== version) {
    throw new Error(
      `manifest version ${JSON.stringify(manifest.version)} does not match package.json ${version}; run "${buildCommand}"`,
    );
  }

  for (const artifact of E2E_ARTIFACTS) {
    if (Object.hasOwn(entries, artifact)) {
      throw new Error(`build contains E2E artifact ${artifact}; run "${buildCommand}" to rebuild the production extension`);
    }
  }
  const permissionLists = [manifest.permissions, manifest.host_permissions];
  if (
    permissionLists.some(
      (list) =>
        Array.isArray(list) &&
        list.some((permission) => typeof permission === 'string' && permission.includes('127.0.0.1')),
    )
  ) {
    throw new Error(
      `build manifest contains the E2E 127.0.0.1 host permission; run "${buildCommand}" to rebuild the production extension`,
    );
  }

  for (const relativePath of BUNDLED_REPO_FILES) {
    const absolutePath = path.join(root, ...relativePath.split('/'));
    if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
      throw new Error(`required release file is missing: ${relativePath}`);
    }
    const contents = new Uint8Array(readFileSync(absolutePath));
    if (contents.length === 0) {
      throw new Error(`required release file is empty: ${relativePath}`);
    }
    if (Object.hasOwn(entries, relativePath)) {
      throw new Error(`release file collides with a build file: ${relativePath}`);
    }
    entries[relativePath] = contents;
  }

  const ordered = Object.fromEntries(
    Object.keys(entries)
      .sort()
      .map((name) => [name, entries[name]]),
  );
  const archive = zipSync(ordered, { level: 6, mtime: ARCHIVE_MTIME });

  mkdirSync(releaseDir, { recursive: true });
  const zipPath = path.join(
    releaseDir,
    isFirefox ? `prygif-${version}-firefox.zip` : `prygif-${version}.zip`,
  );
  writeFileSync(zipPath, archive);

  const sha256 = createHash('sha256').update(archive).digest('hex');
  console.log(`release zip: ${path.relative(root, zipPath)}`);
  console.log(`size: ${statSync(zipPath).size} bytes`);
  console.log(`sha256: ${sha256}`);
}

try {
  main();
} catch (error) {
  console.error(`package-release FAILED: ${error.message}`);
  process.exit(1);
}
