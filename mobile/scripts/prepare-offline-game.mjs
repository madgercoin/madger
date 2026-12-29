// Export the authored game afresh; verification rejects stale or modified assets.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectBuildRevision, verifyBundledBuildRevision } from './offline-revision.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, '.offline-game');
const manifestName = 'offline-manifest.json';
const sha = data => createHash('sha256').update(data).digest('hex');
function walk(directory) {
  return readdirSync(directory).sort().flatMap(name => {
    const path = join(directory, name), info = lstatSync(path);
    if (info.isSymbolicLink()) throw Error('Offline input must not contain symlinks: ' + path);
    return info.isDirectory() ? walk(path) : [path];
  });
}
function sourceFingerprint() {
  const inputs = ['src', 'public', 'assets'].flatMap(name => walk(join(root, name)));
  for (const name of ['package.json', 'package-lock.json', 'app.json', 'app.config.js', 'tsconfig.json']) inputs.push(join(root, name));
  return sha(inputs.sort().map(path => relative(root, path).replaceAll('\\', '/') + '\0' + sha(readFileSync(path))).join('\n'));
}
function exportFiles() {
  return walk(dist).filter(path => relative(dist, path) !== manifestName).map(path => ({
    path: relative(dist, path).replaceAll('\\', '/'), sha256: sha(readFileSync(path)), bytes: lstatSync(path).size,
  }));
}
const mustHave = ['expedition.html', 'blackroot/renderer.mjs', 'blackroot/canal-road-environment.mjs', 'blackroot/canal-road-channel.mjs', 'blackroot/root-ravine.mjs', 'blackroot/guided-crossing.mjs', 'blackroot/forest.pack', 'blackroot/madger-hero.mjs', 'blackroot/river-scene.mjs', 'blackroot/river-voyage.mjs', 'blackroot/caravan-stage.mjs', 'blackroot/native-world-receipt.mjs', 'blackroot/hub-scene.mjs', 'blackroot/hub-layout.mjs', 'blackroot/hub-navigation.mjs', 'blackroot/hub-navigation-data.mjs', 'blackroot/burrow-district-map.mjs', 'blackroot/market-display.mjs', 'blackroot/burrow-water.mjs', 'blackroot/burrow-architecture.mjs', 'blackroot/cinematic-timeline.mjs', 'blackroot/latchford-scene.mjs', 'blackroot/latchford-layout.mjs', 'blackroot/reedbank-scene.mjs', 'blackroot/reedbank-layout.mjs', 'blackroot/settlement-texture-lifetime.mjs', 'blackroot/millmere-visit.mjs', 'blackroot/millmere-scene.mjs', 'blackroot/millmere-art.mjs', 'blackroot/millmere-layout.mjs', 'blackroot/canon/millmere-3.0.json', 'blackroot/vendor/build/three.module.js'];
function validateFiles(files) {
  for (const name of mustHave) if (!files.some(file => file.path === name && file.bytes > 0)) throw Error('Missing authored offline resource: ' + name);
  if (!files.some(file => file.path.startsWith('_expo/static/js/web/') && file.path.endsWith('.js'))) throw Error('Missing exported web application bundle');
}
const verify = process.argv.includes('--verify');
let gitHead;
try { gitHead = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch { /* Explicit source selection also supports an unpacked checkout. */ }
const explicitRevision = process.env.MADGER_BUILD_REVISION;
const buildRevision = selectBuildRevision(explicitRevision, gitHead);
const slug = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo.slug;
function verifyRuntimeRevision(files) {
  return verifyBundledBuildRevision(files.filter(file => file.path.startsWith('_expo/static/js/web/') && file.path.endsWith('.js')).map(file => join(dist, file.path)), slug, buildRevision);
}
console.log(JSON.stringify({ stage: 'offline-build-revision', MADGER_BUILD_REVISION: explicitRevision ?? null, gitHead: gitHead ?? null, selectedBuildRevision: buildRevision }));
if (!verify) {
  const exportEnv = { ...process.env, EXPO_NO_TELEMETRY: '1', MADGER_ANDROID_PREVIEW: '0', MADGER_EXPEDITION_PREVIEW: '0', MADGER_BUILD_REVISION: buildRevision };
  delete exportEnv.EXPO_TOKEN;
  delete exportEnv.APP_MANIFEST; // Expo's inline-manifest override must not replace the selected app config.
  execFileSync(process.execPath, [join(root, 'node_modules/expo/bin/cli'), 'export', '--platform', 'web', '--output-dir', '.offline-game', '--clear'], {
    cwd: root, stdio: 'inherit', env: exportEnv,
  });
  const files = exportFiles(); validateFiles(files);
  verifyRuntimeRevision(files);
  writeFileSync(join(dist, manifestName), JSON.stringify({ version: 1, sourceFingerprint: sourceFingerprint(), files }, null, 2) + '\n');
}
if (!existsSync(join(dist, manifestName))) throw Error('Run npm run export:offline before Android prebuild; no reviewed offline export exists');
const manifest = JSON.parse(readFileSync(join(dist, manifestName), 'utf8'));
if (manifest.version !== 1 || manifest.sourceFingerprint !== sourceFingerprint()) throw Error('Offline export is stale; rerun npm run export:offline for current source');
const actual = exportFiles(); validateFiles(actual);
if (JSON.stringify(actual) !== JSON.stringify(manifest.files)) throw Error('Offline export contents differ from their verified manifest');
verifyRuntimeRevision(actual);
const destinationIndex = process.argv.indexOf('--destination');
if (destinationIndex !== -1) {
  const destination = resolve(process.argv[destinationIndex + 1] || '');
  const allowed = join(root, 'android/app/src/main/assets/expedition');
  if (destination !== allowed) throw Error('Refusing unexpected Android asset destination');
  rmSync(destination, { recursive: true, force: true });
  cpSync(dist, destination, { recursive: true });
}
console.log(`Verified offline authored Expedition: ${actual.length} files, source ${manifest.sourceFingerprint}.`);
