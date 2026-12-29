#!/usr/bin/env python3
"""Inspect the actual source-built installer and create a phone-install ZIP."""
import hashlib
import json
import os
from pathlib import Path
import re
from runpy import run_path
import shutil
import subprocess
import zipfile


# Keep absolute-path imports working for the independent offline-asset verifier.
sdk_tool_command = run_path(str(Path(__file__).with_name('android_build_tools.py')))['sdk_tool_command']

OFFLINE_PREFIX = 'assets/expedition/'
HUB_FILES = {
    'expedition.html', 'blackroot/hub-layout.mjs', 'blackroot/hub-scene.mjs',
    'blackroot/hub-navigation.mjs', 'blackroot/hub-navigation-data.mjs', 'blackroot/burrow-district-map.mjs', 'blackroot/market-display.mjs', 'blackroot/burrow-water.mjs', 'blackroot/burrow-architecture.mjs', 'blackroot/cinematic-timeline.mjs',
    'blackroot/canal-road-environment.mjs', 'blackroot/canal-road-channel.mjs',
    'blackroot/root-ravine.mjs', 'blackroot/guided-crossing.mjs',
    'blackroot/canon/latchford-3.0.json',
    'blackroot/latchford-layout.mjs', 'blackroot/latchford-scene.mjs',
    'blackroot/causeway-environment.mjs', 'blackroot/canon/way02-3.4.json',
    'blackroot/reedbank-layout.mjs', 'blackroot/reedbank-scene.mjs',
    'blackroot/canon/reedbank-kitchen-3.1.json',
    'blackroot/river-voyage.mjs', 'blackroot/river-scene.mjs', 'blackroot/caravan-stage.mjs',
    'blackroot/canon/way03-3.4.json', 'blackroot/native-world-receipt.mjs',
    'blackroot/millmere-layout.mjs', 'blackroot/millmere-scene.mjs',
    'blackroot/millmere-visit.mjs', 'blackroot/millmere-art.mjs',
    'blackroot/canon/millmere-3.0.json',
    'blackroot/renderer.mjs', 'blackroot/madger-hero.mjs', 'blackroot/forest.pack',
    'blackroot/vendor/build/three.module.js',
    'blackroot/vendor/examples/jsm/loaders/GLTFLoader.js',
    'blackroot/vendor/examples/jsm/loaders/RGBELoader.js',
    'blackroot/assets/island_tree_02/island_tree_02_mobile.glb',
    'blackroot/assets/sunrise.hdr',
    *('blackroot/assets/audio/' + name for name in ('step.wav', 'pickup.wav', 'ambience.wav')),
    *(f'blackroot/assets/{name}/{name}_{channel}_1k.jpg'
      for name in ('forest_ground_04', 'aerial_grass_rock', 'bark_brown_02')
      for channel in ('diff', 'nor_gl', 'rough')),
}


def verify_offline_assets(archive, expected_manifest):
    """Verify the packaged WebView game against the freshly exported manifest."""
    manifest_name = OFFLINE_PREFIX + 'offline-manifest.json'
    entries = [item.filename for item in archive.infolist()
               if item.filename.startswith(OFFLINE_PREFIX) and not item.is_dir()]
    if len(entries) != len(set(entries)):
        raise ValueError('Duplicate packaged offline asset')
    manifest_bytes = archive.read(manifest_name)
    if manifest_bytes != expected_manifest:
        raise ValueError('Packaged offline manifest differs from source export')
    manifest = json.loads(manifest_bytes)
    fingerprint = manifest.get('sourceFingerprint', '')
    if manifest.get('version') != 1 or not re.fullmatch(r'[0-9a-f]{64}', fingerprint):
        raise ValueError('Invalid offline source fingerprint')
    files = manifest.get('files')
    if not isinstance(files, list) or not files:
        raise ValueError('Empty offline asset manifest')
    expected = {}
    for item in files:
        name = item['path']
        if (not isinstance(name, str) or not name or '\\' in name
                or any(part in ('', '.', '..') for part in name.split('/'))
                or name == 'offline-manifest.json' or name in expected):
            raise ValueError('Invalid or duplicate offline manifest path')
        if (type(item['bytes']) is not int or item['bytes'] < 0
                or not re.fullmatch(r'[0-9a-f]{64}', item['sha256'])):
            raise ValueError('Invalid offline asset metadata: ' + name)
        expected[name] = item
    missing = HUB_FILES - expected.keys()
    if missing:
        raise ValueError('Missing required 3D settlement resources: ' + ', '.join(sorted(missing)))
    if any(expected[name]['bytes'] <= 0 for name in HUB_FILES):
        raise ValueError('Empty required 3D settlement resource')
    if not any(name.startswith('_expo/static/js/web/') and name.endswith('.js')
               and item['bytes'] > 0 for name, item in expected.items()):
        raise ValueError('Missing offline web application bundle')
    if set(entries) != {manifest_name, *(OFFLINE_PREFIX + name for name in expected)}:
        raise ValueError('Packaged offline asset inventory differs from source export')
    for name, item in expected.items():
        path = OFFLINE_PREFIX + name
        if archive.getinfo(path).file_size != item['bytes']:
            raise ValueError('Packaged offline asset size mismatch: ' + name)
        digest = hashlib.sha256()
        with archive.open(path) as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                digest.update(chunk)
        if digest.hexdigest() != item['sha256']:
            raise ValueError('Packaged offline asset hash mismatch: ' + name)
    return {'status': 'passed', 'sourceFingerprint': fingerprint,
            'fileCount': len(expected), 'manifestSha256': hashlib.sha256(manifest_bytes).hexdigest()}


def main():
    root = Path(__file__).resolve().parents[1]
    apk = root / 'android/app/build/outputs/apk/release/app-release.apk'
    config = json.loads((root / 'app.json').read_text())['expo']
    revision = os.environ['MADGER_BUILD_REVISION']
    if not re.fullmatch(r'[0-9a-f]{40}', revision):
        raise ValueError('A complete source commit SHA is required')
    sdk = Path(os.environ.get('ANDROID_HOME') or os.environ['ANDROID_SDK_ROOT'])
    build_tools = sdk / 'build-tools/36.0.0'

    def run(tool, *args):
        return subprocess.check_output(sdk_tool_command(build_tools, tool, *args), text=True)

    badging = run('aapt', 'dump', 'badging', apk)
    match = re.search(r"package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", badging)
    if not match:
        raise ValueError('APK package metadata is missing')
    package, code, version = match.groups()
    assert package == 'com.madgercoin.preview', package
    assert int(code) == config['android']['versionCode'], (code, config['android']['versionCode'])
    assert version == config['version'], (version, config['version'])
    signing = run('apksigner', 'verify', '--verbose', '--print-certs', apk)
    certificate = re.search(r'Signer #1 certificate SHA-256 digest: ([0-9a-fA-F]+)', signing)
    if not certificate:
        raise ValueError('Verified APK signer certificate was not reported')
    with zipfile.ZipFile(apk) as archive:
        assert archive.testzip() is None, 'APK ZIP integrity failed'
        entries = archive.namelist()
        assert 'AndroidManifest.xml' in entries and 'classes.dex' in entries
        assert any(name.startswith('lib/arm64-v8a/') for name in entries), 'No ARM64 phone libraries'
        bundle = archive.read('assets/index.android.bundle')
        embedded = json.loads(archive.read('assets/app.config'))
        assert embedded.get('extra', {}).get('buildRevision') == revision, 'Embedded source revision does not match the requested commit'
        assert embedded.get('android', {}).get('package') == package, 'Embedded app config package differs from APK'
        assert b'MADGER_NATIVE_SCENERY_BUDGET' in bundle, 'Expedition renderer is missing'
        offline = verify_offline_assets(archive, (root / '.offline-game/offline-manifest.json').read_bytes())
    digest = hashlib.sha256(apk.read_bytes()).hexdigest()
    out = root / 'android-delivery'
    out.mkdir(exist_ok=True)
    stem = f'MADGER-{version}-Expedition-Test-{code}'
    target = out / (stem + '.apk')
    shutil.copyfile(apk, target)
    checksum = f'{digest}  {target.name}\n'
    (out / 'SHA256SUMS.txt').write_text(checksum)
    installer = out / (stem + '-Install.zip')
    with zipfile.ZipFile(installer, 'w', compression=zipfile.ZIP_STORED) as archive:
        archive.write(target, target.name)
        archive.writestr('SHA256SUMS.txt', checksum)
    with zipfile.ZipFile(installer) as archive:
        assert archive.testzip() is None
        assert set(archive.namelist()) == {target.name, 'SHA256SUMS.txt'}
        assert hashlib.sha256(archive.read(target.name)).hexdigest() == digest
    report = dict(package=package, version=version, versionCode=int(code), sourceRevision=revision,
                  signing='verified development-key test APK', signerSha256=certificate[1].lower(),
                  apk=target.name, apkSha256=digest, apkBytes=apk.stat().st_size,
                  zip=installer.name, zipSha256=hashlib.sha256(installer.read_bytes()).hexdigest(),
                  archiveIntegrity='passed', embeddedSourceRevision='matched',
                  offlineAssets=offline,
                  phoneAbi='arm64-v8a', physicalPhoneTest='not performed', runtimeQA='pending')
    (out / 'build-verification.json').write_text(json.dumps(report, indent=2) + '\n')
    (out / 'apksigner-verification.txt').write_text(signing)
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
