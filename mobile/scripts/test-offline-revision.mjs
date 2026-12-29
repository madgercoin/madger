import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectBuildRevision, verifyBundledBuildRevision } from './offline-revision.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const a = 'a'.repeat(40), b = 'b'.repeat(40), slug = 'madger-fixture';
const manifest = revision => ({ name: 'MADGER fixture', slug, sdkVersion: '57.0.0', extra: { buildRevision: revision } });
const literal = value => JSON.stringify(JSON.stringify(value));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const inspect = (sources, revision = a) => verifyBundledBuildRevision(Object.keys(sources), slug, revision, file => sources[file]);

test('revision selection supports Git fallback and rejects stale or incomplete explicit pins', () => {
  assert.equal(selectBuildRevision(undefined, a), a);
  assert.equal(selectBuildRevision(a, a), a);
  assert.equal(selectBuildRevision(a, undefined), a);
  assert.throws(() => selectBuildRevision(a, b), /differs from Git HEAD/);
  for (const value of ['', 'local-development', 'abc', 'A'.repeat(40), a + '\\n']) {
    assert.throws(() => selectBuildRevision(value, a), /full lowercase Git revision/);
  }
  assert.throws(() => selectBuildRevision(undefined, undefined), /required/);
});

test('actual encoded Expo config is required; decoy tokens and stale companion manifests fail', () => {
  const current = 'const config = ' + literal(manifest(a)) + ';';
  const stale = 'const config = ' + literal(manifest(b)) + '; const unrelated = "' + a + '";';
  assert.equal(inspect({ 'entry.js': current }).manifestCount, 1);
  assert.equal(inspect({ 'entry.js': current, 'other.js': current }).manifestCount, 2);
  assert.throws(() => inspect({ 'entry.js': stale }), /revision mismatch/);
  assert.throws(() => inspect({ 'entry.js': current, 'other.js': stale }), /revision mismatch/);
  assert.throws(() => inspect({ 'entry.js': 'const unrelated = "' + a + '";' }), /No matching bundled/);
  assert.throws(() => inspect({ 'entry.js': literal({ ...manifest(a), slug: 'other-app' }) }), /No matching bundled/);
  assert.throws(() => inspect({ 'entry.js': literal({ name: 'fixture', slug, sdkVersion: '57.0.0' }) }), /revision mismatch/);
  assert.throws(() => inspect({ 'entry.js': literal({ slug, extra: { buildRevision: a } }) }), /No matching bundled/);
  const escaped = { ...manifest(a), description: 'A "quoted" value and \\ slash' };
  assert.equal(inspect({ 'entry.js': literal(escaped) }).manifestCount, 1);
});

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'madger-offline-revision-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ['src', 'public', 'assets', 'scripts', 'node_modules/expo/bin']) mkdirSync(join(root, name), { recursive: true });
  writeFileSync(join(root, '.gitignore'), 'node_modules/\n.offline-game/\nfixture-cli-call.json\nandroid/\n');
  writeFileSync(join(root, 'src/index.js'), 'export default 1;\n');
  writeFileSync(join(root, 'assets/fixture.txt'), 'owned test fixture\n');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: slug, version: '1.0.0', scripts: { android: 'expo start --android', ios: 'expo start --ios' } }, null, 2) + '\n');
  writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ name: slug, version: '1.0.0', lockfileVersion: 3, packages: {} }) + '\n');
  writeFileSync(join(root, 'app.json'), JSON.stringify({ expo: { name: 'MADGER fixture', slug, version: '1.0.0' } }) + '\n');
  writeFileSync(join(root, 'app.config.js'), 'module.exports=({config})=>({...config,extra:{buildRevision:process.env.MADGER_BUILD_REVISION||"local-development"}});\n');
  writeFileSync(join(root, 'tsconfig.json'), '{}\n');
  const required = ['expedition.html', 'blackroot/renderer.mjs', 'blackroot/canal-road-environment.mjs', 'blackroot/canal-road-channel.mjs', 'blackroot/root-ravine.mjs', 'blackroot/guided-crossing.mjs', 'blackroot/forest.pack', 'blackroot/madger-hero.mjs',
    'blackroot/river-scene.mjs', 'blackroot/river-voyage.mjs', 'blackroot/caravan-stage.mjs', 'blackroot/native-world-receipt.mjs',
    'blackroot/hub-scene.mjs', 'blackroot/hub-layout.mjs', 'blackroot/hub-navigation.mjs', 'blackroot/hub-navigation-data.mjs', 'blackroot/burrow-district-map.mjs', 'blackroot/market-display.mjs', 'blackroot/burrow-water.mjs', 'blackroot/burrow-architecture.mjs', 'blackroot/cinematic-timeline.mjs', 'blackroot/latchford-scene.mjs', 'blackroot/latchford-layout.mjs', 'blackroot/reedbank-scene.mjs', 'blackroot/reedbank-layout.mjs', 'blackroot/settlement-texture-lifetime.mjs', 'blackroot/millmere-visit.mjs', 'blackroot/millmere-scene.mjs', 'blackroot/millmere-art.mjs',
    'blackroot/millmere-layout.mjs', 'blackroot/canon/millmere-3.0.json', 'blackroot/vendor/build/three.module.js'];
  for (const name of required) {
    const file = join(root, 'public', name); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, 'fixture:' + name);
  }
  for (const name of ['prepare-offline-game.mjs', 'offline-revision.mjs']) cpSync(join(here, name), join(root, 'scripts', name));
  const cli = [
    "const fs=require('node:fs'),path=require('node:path');",
    "const root=process.cwd(),dist=path.join(root,'.offline-game'),audit=path.join(root,'fixture-cli-call.json');",
    "const prior=fs.existsSync(audit)?JSON.parse(fs.readFileSync(audit,'utf8')).calls:0;",
    "fs.writeFileSync(audit,JSON.stringify({calls:prior+1,argv:process.argv.slice(2),revision:process.env.MADGER_BUILD_REVISION,override:process.env.APP_MANIFEST??null}));",
    "fs.rmSync(dist,{recursive:true,force:true});fs.cpSync(path.join(root,'public'),dist,{recursive:true});",
    "const app=JSON.parse(fs.readFileSync(path.join(root,'app.json'),'utf8')).expo;",
    "const manifest={...app,sdkVersion:'57.0.0',extra:{buildRevision:process.env.FIXTURE_RUNTIME_REVISION||process.env.MADGER_BUILD_REVISION}};",
    "const target=path.join(dist,'_expo/static/js/web/entry-fixture.js');fs.mkdirSync(path.dirname(target),{recursive:true});",
    "fs.writeFileSync(target,'const manifest='+JSON.stringify(JSON.stringify(manifest))+';');",
  ].join('\n');
  writeFileSync(join(root, 'node_modules/expo/bin/cli'), cli);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const commit = name => git('-c', 'user.name=MADGER test fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', name);
  git('init', '--quiet'); git('add', '.'); commit('initial fixture');
  const head = () => git('rev-parse', 'HEAD');
  const run = (args = [], additions = {}) => {
    const env = { ...process.env }; delete env.MADGER_BUILD_REVISION; delete env.APP_MANIFEST; delete env.FIXTURE_RUNTIME_REVISION;
    return spawnSync(process.execPath, [join(root, 'scripts/prepare-offline-game.mjs'), ...args], { cwd: root, env: { ...env, ...additions }, encoding: 'utf8' });
  };
  return { root, git, commit, head, run,
    manifestPath: join(root, '.offline-game/offline-manifest.json'),
    auditPath: join(root, 'fixture-cli-call.json'),
    destination: join(root, 'android/app/src/main/assets/expedition') };
}

function passed(result) { assert.equal(result.status, 0, result.stdout + result.stderr); }
function failed(result, pattern) { assert.notEqual(result.status, 0); assert.match(result.stderr, pattern); }

test('real exporter CLI passes --clear and the selected revision, removes inherited config override, and verifies without exporting', t => {
  const f = fixture(t), revision = f.head();
  passed(f.run([], { MADGER_BUILD_REVISION: revision, APP_MANIFEST: JSON.stringify(manifest(b)) }));
  const audit = readFileSync(f.auditPath), observed = JSON.parse(audit);
  assert.deepEqual(observed.argv, ['export', '--platform', 'web', '--output-dir', '.offline-game', '--clear']);
  assert.equal(observed.revision, revision); assert.equal(observed.override, null);
  const before = readFileSync(f.manifestPath), value = JSON.parse(before);
  assert.equal(value.version, 1); assert.deepEqual(Object.keys(value).sort(), ['files', 'sourceFingerprint', 'version']);
  const verification = f.run(['--verify']); passed(verification);
  assert.match(verification.stdout, new RegExp('"MADGER_BUILD_REVISION":null.*"selectedBuildRevision":"' + revision + '"'));
  assert.deepEqual(readFileSync(f.manifestPath), before); assert.deepEqual(readFileSync(f.auditPath), audit);
});

test('an unchanged authored fingerprint cannot validate or copy a stale runtime after a QA-only Git revision change', t => {
  const f = fixture(t), oldHead = f.head(); passed(f.run());
  const oldManifest = readFileSync(f.manifestPath), oldFingerprint = JSON.parse(oldManifest).sourceFingerprint;
  writeFileSync(join(f.root, 'notes.md'), 'QA-only change outside authored inputs\n'); f.git('add', 'notes.md'); f.commit('new source selection');
  const selected = f.head(); assert.notEqual(selected, oldHead);
  const audit = readFileSync(f.auditPath);
  failed(f.run(['--verify'], { MADGER_BUILD_REVISION: selected }), /Bundled Expo manifest revision mismatch/);
  failed(f.run(['--verify', '--destination', f.destination]), /Bundled Expo manifest revision mismatch/);
  assert.equal(existsSync(f.destination), false);
  assert.deepEqual(readFileSync(f.manifestPath), oldManifest); assert.deepEqual(readFileSync(f.auditPath), audit);
  failed(f.run([], { MADGER_BUILD_REVISION: oldHead }), /differs from Git HEAD/);
  assert.deepEqual(readFileSync(f.auditPath), audit, 'wrong explicit revision must fail before exporter invocation');
  passed(f.run());
  const newManifest = JSON.parse(readFileSync(f.manifestPath));
  assert.equal(newManifest.sourceFingerprint, oldFingerprint, 'only revision selection changed');
  assert.notEqual(sha(readFileSync(f.manifestPath)), sha(oldManifest));
  assert.equal(JSON.parse(readFileSync(f.auditPath)).revision, selected);
  passed(f.run(['--verify']));
});

test('a stale CLI result cannot mint a manifest despite a selected current revision', t => {
  const f = fixture(t);
  failed(f.run([], { MADGER_BUILD_REVISION: f.head(), FIXTURE_RUNTIME_REVISION: b }), /Bundled Expo manifest revision mismatch/);
  assert.equal(existsSync(f.manifestPath), false);
});

test('the documented prebuild package-script transform still requires and accepts fresh version1 assets and destination copy', t => {
  const f = fixture(t); passed(f.run());
  const before = JSON.parse(readFileSync(f.manifestPath));
  const pkgPath = join(f.root, 'package.json'), pkg = JSON.parse(readFileSync(pkgPath));
  pkg.scripts.android = 'expo run:android'; pkg.scripts.ios = 'expo run:ios';
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
  failed(f.run(['--verify']), /Offline export is stale/);
  passed(f.run(['--destination', f.destination], { MADGER_BUILD_REVISION: f.head() }));
  const after = JSON.parse(readFileSync(f.manifestPath));
  assert.equal(after.version, 1); assert.notEqual(after.sourceFingerprint, before.sourceFingerprint);
  assert.deepEqual(readFileSync(join(f.destination, 'offline-manifest.json')), readFileSync(f.manifestPath));
  for (const file of after.files) {
    const bytes = readFileSync(join(f.destination, file.path));
    assert.equal(bytes.length, file.bytes); assert.equal(sha(bytes), file.sha256);
  }
  passed(f.run(['--verify']));
  writeFileSync(join(f.root, '.offline-game/blackroot/renderer.mjs'), 'tampered export');
  failed(f.run(['--verify']), /contents differ/);
});

test('offline exporter rejects an incomplete settlement module set before writing a manifest', t => {
  for (const name of ['caravan-stage.mjs','canal-road-channel.mjs','root-ravine.mjs','guided-crossing.mjs','hub-scene.mjs','hub-layout.mjs','hub-navigation.mjs','hub-navigation-data.mjs','burrow-district-map.mjs','market-display.mjs','burrow-water.mjs','burrow-architecture.mjs','cinematic-timeline.mjs','latchford-scene.mjs','latchford-layout.mjs','reedbank-scene.mjs','reedbank-layout.mjs','settlement-texture-lifetime.mjs']) {
    const f = fixture(t);
    rmSync(join(f.root,'public','blackroot',name));
    failed(f.run(), new RegExp('Missing authored offline resource: blackroot/'+name.replaceAll('.','\\.')));
    assert.equal(existsSync(f.manifestPath),false);
  }
});

test('ravine and crossing must be nonempty and unchanged before copying into Android assets', t => {
  for (const name of ['blackroot/root-ravine.mjs', 'blackroot/guided-crossing.mjs']) {
    const f = fixture(t), source = join(f.root, 'public', name), exported = join(f.root, '.offline-game', name);
    const bytes = readFileSync(source);
    writeFileSync(source, '');
    failed(f.run(), new RegExp('Missing authored offline resource: ' + name.replaceAll('.', '\\.')));
    assert.equal(existsSync(f.manifestPath), false);
    writeFileSync(source, bytes);
    passed(f.run());
    writeFileSync(exported, Buffer.alloc(bytes.length, 0x78));
    const copy = () => f.run(['--verify', '--destination', f.destination]);
    failed(copy(), /contents differ/);
    assert.equal(existsSync(f.destination), false);
    writeFileSync(exported, bytes);
    passed(copy());
    assert.deepEqual(readFileSync(join(f.destination, name)), bytes);
    writeFileSync(source, 'export const updated = true;');
    failed(copy(), /Offline export is stale/);
    assert.deepEqual(readFileSync(join(f.destination, name)), bytes);
  }
});
