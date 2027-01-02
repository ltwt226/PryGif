// Build-time guard for the production MV3 (Chrome) and MV2 (Firefox) manifests.
// Reads .output/chrome-mv3 or .output/firefox-mv2 and fails unless the built
// extension matches the approved permission, host, and CSP contract.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const isFirefox = process.argv.includes('--firefox');
const OUTPUT_DIR = path.resolve(
  SCRIPT_DIR,
  '..',
  '.output',
  isFirefox ? 'firefox-mv2' : 'chrome-mv3',
);
const MANIFEST_PATH = path.join(OUTPUT_DIR, 'manifest.json');
const PACKAGE_PATH = path.resolve(SCRIPT_DIR, '..', 'package.json');
const BUILD_COMMAND = isFirefox ? 'npm run build:firefox' : 'npm run build';

const EXPECTED_PERMISSIONS = ['storage', 'downloads', 'offscreen'];
const EXPECTED_HOST_PERMISSIONS = [
  'https://x.com/*',
  'https://www.x.com/*',
  'https://twitter.com/*',
  'https://www.twitter.com/*',
  'https://video.twimg.com/*',
  'https://pbs.twimg.com/*',
];
const EXPECTED_FIREFOX_PERMISSIONS = [
  'storage',
  'downloads',
  ...EXPECTED_HOST_PERMISSIONS,
];
const EXPECTED_FIREFOX_GECKO_ID = 'prygif@ltwt226.github.io';
const EXPECTED_FIREFOX_MIN_VERSION = '128.0';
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
const EXPECTED_FIREFOX_MANIFEST_KEYS = [
  'manifest_version',
  'name',
  'description',
  'version',
  'icons',
  'permissions',
  'browser_specific_settings',
  'browser_action',
  'background',
  'content_security_policy',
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

/** Fails closed on extra or missing top-level manifest keys. */
function checkManifestKeys(manifest, expectedKeys) {
  const actualKeys = Object.keys(manifest);
  const unexpectedKeys = actualKeys.filter((key) => !expectedKeys.includes(key));
  const missingKeys = expectedKeys.filter((key) => !Object.hasOwn(manifest, key));
  check(
    unexpectedKeys.length === 0,
    `manifest has unexpected top-level keys: ${JSON.stringify(unexpectedKeys)}`,
  );
  check(
    missingKeys.length === 0,
    `manifest is missing expected top-level keys: ${JSON.stringify(missingKeys)}`,
  );
}

/** Fails closed on extra or missing keys of a nested manifest object. */
function checkObjectKeys(label, value, expectedKeys) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    errors.push(`${label} must be an object (got ${describe(value)})`);
    return;
  }
  const actualKeys = Object.keys(value);
  const unexpectedKeys = actualKeys.filter((key) => !expectedKeys.includes(key));
  const missingKeys = expectedKeys.filter((key) => !Object.hasOwn(value, key));
  check(
    unexpectedKeys.length === 0,
    `${label} has unexpected keys: ${JSON.stringify(unexpectedKeys)}`,
  );
  check(
    missingKeys.length === 0,
    `${label} is missing expected keys: ${JSON.stringify(missingKeys)}`,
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

function checkNoLocalhostPermission(label, list) {
  if (!isStringArray(list)) {
    errors.push(`${label} must be an array of strings (got ${describe(list)})`);
    return;
  }
  check(
    !list.some((origin) => origin.includes('127.0.0.1')),
    `${label} must not include 127.0.0.1 in the production manifest`,
  );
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

if (!existsSync(MANIFEST_PATH)) {
  console.error(
    `manifest check FAILED: ${MANIFEST_PATH} does not exist. Run "${BUILD_COMMAND}" first.`,
  );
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

// Identity and asset checks shared by both browser manifests.
check(manifest.name === 'PryGif', `name must be "PryGif" (got ${describe(manifest.name)})`);
check(
  typeof manifest.version === 'string' && manifest.version.length > 0,
  `version must be a non-empty string (got ${describe(manifest.version)})`,
);
check(
  manifest.version === packageVersion,
  `version must match package.json (${describe(packageVersion)}; got ${describe(manifest.version)})`,
);
checkIconMap('icons', manifest.icons);

if (isFirefox) {
  check(
    manifest.manifest_version === 2,
    `manifest_version must be 2 (got ${describe(manifest.manifest_version)})`,
  );
  checkManifestKeys(manifest, EXPECTED_FIREFOX_MANIFEST_KEYS);
  checkObjectKeys('background', manifest.background, ['persistent', 'scripts']);
  checkObjectKeys('browser_action', manifest.browser_action, [
    'default_icon',
    'default_popup',
    'default_title',
  ]);
  checkObjectKeys('browser_specific_settings', manifest.browser_specific_settings, ['gecko']);
  checkObjectKeys(
    'browser_specific_settings.gecko',
    manifest.browser_specific_settings?.gecko,
    ['id', 'strict_min_version', 'data_collection_permissions'],
  );
  checkObjectKeys(
    'browser_specific_settings.gecko.data_collection_permissions',
    manifest.browser_specific_settings?.gecko?.data_collection_permissions,
    ['required'],
  );
  check(
    manifest.browser_action && manifest.browser_action.default_popup === 'popup.html',
    `browser_action.default_popup must be "popup.html" (got ${describe(manifest.browser_action?.default_popup)})`,
  );
  check(
    manifest.browser_action?.default_title === 'PryGif',
    `browser_action.default_title must be "PryGif" (got ${describe(manifest.browser_action?.default_title)})`,
  );
  checkIconMap('browser_action.default_icon', manifest.browser_action?.default_icon);
  check(
    isStringArray(manifest.background?.scripts) &&
      manifest.background.scripts.length === 1 &&
      manifest.background.scripts[0] === 'background.js',
    `background.scripts must equal ["background.js"] (got ${describe(manifest.background?.scripts)})`,
  );
  check(
    manifest.background?.persistent === true,
    `background.persistent must be true (got ${describe(manifest.background?.persistent)})`,
  );
  check(
    manifest.background?.service_worker === undefined,
    `background.service_worker must not be present in the Firefox manifest (got ${describe(manifest.background?.service_worker)})`,
  );
  checkStringSet('permissions', manifest.permissions, EXPECTED_FIREFOX_PERMISSIONS);
  check(
    !Object.hasOwn(manifest, 'host_permissions'),
    `host_permissions must not be present in the Firefox manifest (got ${describe(manifest.host_permissions)})`,
  );
  checkNoLocalhostPermission('permissions', manifest.permissions);
  const gecko = manifest.browser_specific_settings?.gecko;
  check(
    gecko?.id === EXPECTED_FIREFOX_GECKO_ID,
    `browser_specific_settings.gecko.id must be ${JSON.stringify(EXPECTED_FIREFOX_GECKO_ID)} (got ${describe(gecko?.id)})`,
  );
  check(
    gecko?.strict_min_version === EXPECTED_FIREFOX_MIN_VERSION,
    `browser_specific_settings.gecko.strict_min_version must be ${JSON.stringify(EXPECTED_FIREFOX_MIN_VERSION)} (got ${describe(gecko?.strict_min_version)})`,
  );
  checkStringSet(
    'browser_specific_settings.gecko.data_collection_permissions.required',
    gecko?.data_collection_permissions?.required,
    ['none'],
  );
  check(
    manifest.update_url === undefined,
    `update_url must not be present in the Firefox manifest (got ${describe(manifest.update_url)})`,
  );
  check(
    gecko?.update_url === undefined,
    `browser_specific_settings.gecko.update_url must not be present (got ${describe(gecko?.update_url)})`,
  );
  check(
    manifest.content_security_policy === EXPECTED_CSP,
    `content_security_policy must be ${JSON.stringify(EXPECTED_CSP)} ` +
      `(got ${describe(manifest.content_security_policy)})`,
  );
} else {
  check(manifest.manifest_version === 3, `manifest_version must be 3 (got ${describe(manifest.manifest_version)})`);
  check(
    manifest.action && manifest.action.default_popup === 'popup.html',
    `action.default_popup must be "popup.html" (got ${describe(manifest.action?.default_popup)})`,
  );
  // The toolbar action needs its own default_icon map; manifest.icons alone
  // leaves Chromium showing a generated letter placeholder for the action.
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
  checkManifestKeys(manifest, EXPECTED_MANIFEST_KEYS);

  checkStringSet('permissions', manifest.permissions, EXPECTED_PERMISSIONS);
  checkStringSet('host_permissions', manifest.host_permissions, EXPECTED_HOST_PERMISSIONS);
  checkNoLocalhostPermission('host_permissions', manifest.host_permissions);

  check(
    manifest.content_security_policy?.extension_pages === EXPECTED_CSP,
    `content_security_policy.extension_pages must be ${JSON.stringify(EXPECTED_CSP)} ` +
      `(got ${describe(manifest.content_security_policy?.extension_pages)})`,
  );
}

for (const runtimeFile of REQUIRED_RUNTIME_FILES) {
  const runtimePath = path.join(OUTPUT_DIR, runtimeFile);
  const exists = existsSync(runtimePath);
  const size = exists ? statSync(runtimePath).size : 0;
  check(
    exists && size > 0,
    `required runtime file ${JSON.stringify(runtimeFile)} must exist and be non-empty in ${OUTPUT_DIR}`,
  );
}

checkContentScripts(manifest);

// E2E-only artifacts and compile-time flags must never leak into production.
for (const artifact of ['bridge.html', 'bridge.js']) {
  const artifactPath = path.join(OUTPUT_DIR, artifact);
  check(!existsSync(artifactPath), `${artifactPath} must not exist in the production build`);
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
