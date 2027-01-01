// Build-time guard for the production MV3 manifest.
// Reads .output/chrome-mv3/manifest.json and fails unless the built
// extension matches the approved permission, host, and CSP contract.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = path.resolve(SCRIPT_DIR, '..', '.output', 'chrome-mv3');
const MANIFEST_PATH = path.join(OUTPUT_DIR, 'manifest.json');
const PACKAGE_PATH = path.resolve(SCRIPT_DIR, '..', 'package.json');

const EXPECTED_PERMISSIONS = ['storage', 'downloads', 'offscreen'];
const EXPECTED_HOST_PERMISSIONS = [
  'https://x.com/*',
  'https://www.x.com/*',
  'https://twitter.com/*',
  'https://www.twitter.com/*',
  'https://video.twimg.com/*',
  'https://pbs.twimg.com/*',
];
const EXPECTED_CSP =
  "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';";
const EXPECTED_CONTENT_SCRIPT_MATCHES = [
  'https://x.com/*',
  'https://www.x.com/*',
  'https://twitter.com/*',
  'https://www.twitter.com/*',
];
const EXPECTED_ICON_SIZES = ['16', '32', '48', '96', '128'];
const EXPECTED_MIN_CHROME_VERSION = '123';
const EXPECTED_MANIFEST_KEYS = [
  'manifest_version',
  'name',
  'description',
  'version',
  'icons',
  'permissions',
  'host_permissions',
  'content_security_policy',
  'minimum_chrome_version',
  'action',
  'background',
  'content_scripts',
];
const REQUIRED_RUNTIME_FILES = [
  'background.js',
  'popup.html',
  'offscreen.html',
  'theme-boot.js',
  'gifsicle-worker.js',
  'ffmpeg/ffmpeg-core.js',
  'ffmpeg/ffmpeg-core.wasm',
  'ffmpeg/worker.js',
  'ffmpeg/const.js',
  'ffmpeg/utils.js',
  'ffmpeg/errors.js',
];

const errors = [];

function check(condition, message) {
  if (!condition) errors.push(message);
}

function isStringArray(value) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function describe(value) {
  return value === undefined ? 'missing' : JSON.stringify(value);
}

/** Compares an actual list to an expected list as sets, rejecting duplicates. */
function checkStringSet(label, actual, expected) {
  if (!isStringArray(actual)) {
    errors.push(`${label} must be an array of strings (got ${describe(actual)})`);
    return;
  }
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  const duplicate = actual.find((item, index) => actual.indexOf(item) !== index);
  check(!duplicate, `${label} contains duplicate entry ${describe(duplicate)}`);
  const missing = expected.filter((item) => !actualSet.has(item));
  const extra = [...actualSet].filter((item) => !expectedSet.has(item));
  check(
    missing.length === 0 && extra.length === 0,
    `${label} must equal ${JSON.stringify(expected)} as a set ` +
      `(got ${JSON.stringify(actual)}` +
      (missing.length ? `; missing ${JSON.stringify(missing)}` : '') +
      (extra.length ? `; unexpected ${JSON.stringify(extra)}` : '') +
      ')',
  );
}

/** Fails closed unless the manifest has exactly the hook + relay content scripts. */
function checkContentScripts(manifest) {
  const contentScripts = manifest.content_scripts;
  if (!Array.isArray(contentScripts)) {
    errors.push(`content_scripts must be an array (got ${describe(contentScripts)})`);
    return;
  }
  check(
    contentScripts.length === 2,
    `content_scripts must contain exactly 2 entries (got ${contentScripts.length})`,
  );

  let hookEntries = 0;
  let relayEntries = 0;

  contentScripts.forEach((entry, index) => {
    const label = `content_scripts[${index}]`;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${label} must be an object (got ${describe(entry)})`);
      return;
    }
    checkStringSet(`${label}.matches`, entry.matches, EXPECTED_CONTENT_SCRIPT_MATCHES);
    check(
      entry.run_at === 'document_start',
      `${label}.run_at must be "document_start" (got ${describe(entry.run_at)})`,
    );
    check(
      entry.all_frames === undefined || entry.all_frames === false,
      `${label}.all_frames must be absent or false (got ${describe(entry.all_frames)})`,
    );
    check(
      entry.css === undefined,
      `${label}.css must not be present (content scripts inject no styles; got ${describe(entry.css)})`,
    );
    if (!isStringArray(entry.js) || entry.js.length === 0) {
      errors.push(`${label}.js must be a non-empty array of strings (got ${describe(entry.js)})`);
      return;
    }
    check(
      entry.js.length === 1,
      `${label}.js must contain exactly one script (got ${JSON.stringify(entry.js)})`,
    );
    for (const script of entry.js) {
      check(
        existsSync(path.join(OUTPUT_DIR, script)),
        `${label}.js file ${JSON.stringify(script)} must exist in ${OUTPUT_DIR}`,
      );
    }

    const mainScript = entry.js[0];
    if (mainScript.includes('prygif-hook')) {
      hookEntries += 1;
      check(
        entry.world === 'MAIN',
        `${label} (prygif-hook) must have world "MAIN" (got ${describe(entry.world)})`,
      );
    } else if (mainScript.includes('prygif-relay')) {
      relayEntries += 1;
      check(
        entry.world === undefined || entry.world === 'ISOLATED',
        `${label} (prygif-relay) must not run in the MAIN world (got ${describe(entry.world)})`,
      );
    } else {
      errors.push(
        `${label}.js[0] must reference prygif-hook or prygif-relay (got ${describe(mainScript)})`,
      );
    }
  });

  check(
    hookEntries === 1,
    `content_scripts must contain exactly one prygif-hook entry (got ${hookEntries})`,
  );
  check(
    relayEntries === 1,
    `content_scripts must contain exactly one prygif-relay entry (got ${relayEntries})`,
  );
}

function checkIconMap(label, iconMap) {
  if (iconMap === null || typeof iconMap !== 'object' || Array.isArray(iconMap)) {
    errors.push(`${label} must be an object (got ${describe(iconMap)})`);
    return;
  }
  for (const size of EXPECTED_ICON_SIZES) {
    const iconPath = iconMap[size];
    check(
      typeof iconPath === 'string' && iconPath.length > 0,
      `${label}.${size} must be set (got ${describe(iconPath)})`,
    );
    if (typeof iconPath === 'string' && iconPath.length > 0) {
      check(
        existsSync(path.join(OUTPUT_DIR, iconPath)),
        `${label}.${size} file ${JSON.stringify(iconPath)} must exist in ${OUTPUT_DIR}`,
      );
    }
  }
}

if (!existsSync(MANIFEST_PATH)) {
  console.error(`manifest check FAILED: ${MANIFEST_PATH} does not exist. Run "npm run build" first.`);
  process.exit(1);
}

let manifest;
try {
  manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
} catch (error) {
  console.error(`manifest check FAILED: could not parse ${MANIFEST_PATH}: ${error.message}`);
  process.exit(1);
}

if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
  console.error('manifest check FAILED: manifest.json must contain a JSON object');
  process.exit(1);
}

let packageVersion;
try {
  packageVersion = JSON.parse(readFileSync(PACKAGE_PATH, 'utf8')).version;
} catch (error) {
  console.error(`manifest check FAILED: could not read version from ${PACKAGE_PATH}: ${error.message}`);
  process.exit(1);
}

check(manifest.manifest_version === 3, `manifest_version must be 3 (got ${describe(manifest.manifest_version)})`);
check(manifest.name === 'PryGif', `name must be "PryGif" (got ${describe(manifest.name)})`);
check(
  typeof manifest.version === 'string' && manifest.version.length > 0,
  `version must be a non-empty string (got ${describe(manifest.version)})`,
);
check(
  manifest.version === packageVersion,
  `version must match package.json (${describe(packageVersion)}; got ${describe(manifest.version)})`,
);
check(
  manifest.action && manifest.action.default_popup === 'popup.html',
  `action.default_popup must be "popup.html" (got ${describe(manifest.action?.default_popup)})`,
);
// The toolbar action needs its own default_icon map; manifest.icons alone
// leaves Chromium showing a generated letter placeholder for the action.
checkIconMap('icons', manifest.icons);
checkIconMap('action.default_icon', manifest.action?.default_icon);
check(
  manifest.background?.service_worker === 'background.js',
  `background.service_worker must be "background.js" (got ${describe(manifest.background?.service_worker)})`,
);
check(
  manifest.minimum_chrome_version === EXPECTED_MIN_CHROME_VERSION,
  `minimum_chrome_version must be ${JSON.stringify(EXPECTED_MIN_CHROME_VERSION)} (got ${describe(manifest.minimum_chrome_version)})`,
);

// Fail closed on extra manifest surfaces (optional permissions, web-accessible
// resources, externally_connectable, update_url, keys, etc.).
const actualKeys = Object.keys(manifest);
const unexpectedKeys = actualKeys.filter((key) => !EXPECTED_MANIFEST_KEYS.includes(key));
const missingKeys = EXPECTED_MANIFEST_KEYS.filter((key) => !Object.hasOwn(manifest, key));
check(
  unexpectedKeys.length === 0,
  `manifest has unexpected top-level keys: ${JSON.stringify(unexpectedKeys)}`,
);
check(
  missingKeys.length === 0,
  `manifest is missing expected top-level keys: ${JSON.stringify(missingKeys)}`,
);

for (const runtimeFile of REQUIRED_RUNTIME_FILES) {
  const runtimePath = path.join(OUTPUT_DIR, runtimeFile);
  const exists = existsSync(runtimePath);
  const size = exists ? statSync(runtimePath).size : 0;
  check(
    exists && size > 0,
    `required runtime file ${JSON.stringify(runtimeFile)} must exist and be non-empty in ${OUTPUT_DIR}`,
  );
}

checkStringSet('permissions', manifest.permissions, EXPECTED_PERMISSIONS);
checkStringSet('host_permissions', manifest.host_permissions, EXPECTED_HOST_PERMISSIONS);

if (isStringArray(manifest.host_permissions)) {
  check(
    !manifest.host_permissions.some((origin) => origin.includes('127.0.0.1')),
    'host_permissions must not include 127.0.0.1 in the production manifest',
  );
}

check(
  manifest.content_security_policy?.extension_pages === EXPECTED_CSP,
  `content_security_policy.extension_pages must be ${JSON.stringify(EXPECTED_CSP)} ` +
    `(got ${describe(manifest.content_security_policy?.extension_pages)})`,
);

checkContentScripts(manifest);

// E2E-only artifacts and compile-time flags must never leak into production.
for (const artifact of ['bridge.html', 'bridge.js']) {
  const artifactPath = path.join(OUTPUT_DIR, artifact);
  check(!existsSync(artifactPath), `${artifactPath} must not exist in the production build`);
}

function listFiles(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(entryPath));
    else if (entry.isFile()) files.push(entryPath);
  }
  return files;
}

for (const file of listFiles(OUTPUT_DIR)) {
  if (!/\.(?:js|html)$/i.test(file)) continue;
  const contents = readFileSync(file, 'utf8');
  check(
    !contents.includes('__PRYGIF_E2E__'),
    `${path.relative(OUTPUT_DIR, file)} must not contain the __PRYGIF_E2E__ identifier in the production build`,
  );
}

if (errors.length > 0) {
  console.error('manifest check FAILED:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log('manifest OK');
