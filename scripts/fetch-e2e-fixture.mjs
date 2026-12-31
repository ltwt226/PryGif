// Downloads the small public 360p sample clip used by the pipeline e2e test
// into the gitignored fixture cache. Skips the download when already present.
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURE_URL =
  'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destination = path.join(root, 'tests', 'fixtures', '.cache', 'sample-360.mp4');

function isMp4(buffer) {
  return buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';
}

if (existsSync(destination) && statSync(destination).size > 0) {
  console.log(`fixtures:e2e: using cached ${destination}`);
  process.exit(0);
}

let response;
try {
  response = await fetch(FIXTURE_URL, { redirect: 'follow' });
} catch (error) {
  console.error(`fixtures:e2e: could not download ${FIXTURE_URL}: ${error.message}`);
  process.exit(1);
}
if (!response.ok) {
  console.error(`fixtures:e2e: ${FIXTURE_URL} returned HTTP ${response.status}`);
  process.exit(1);
}

const bytes = Buffer.from(await response.arrayBuffer());
if (bytes.length === 0 || !isMp4(bytes)) {
  console.error('fixtures:e2e: downloaded content is not an MP4 file');
  process.exit(1);
}

mkdirSync(path.dirname(destination), { recursive: true });
writeFileSync(destination, bytes);
console.log(`fixtures:e2e: saved ${bytes.length} bytes to ${destination}`);
