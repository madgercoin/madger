import hashlib
import importlib.util
import io
import json
from pathlib import Path
import unittest
import warnings
import zipfile

spec = importlib.util.spec_from_file_location(
    'package_preview', Path(__file__).with_name('package-android-preview.py'))
preview = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preview)

WAY02_FILES = ('blackroot/causeway-environment.mjs', 'blackroot/canon/way02-3.4.json')
REEDBANK_FILES = ('blackroot/reedbank-layout.mjs', 'blackroot/reedbank-scene.mjs',
                  'blackroot/canon/reedbank-kitchen-3.1.json')

NEW_WORLD_FILES = ('blackroot/root-ravine.mjs', 'blackroot/guided-crossing.mjs',
    'blackroot/river-voyage.mjs', 'blackroot/river-scene.mjs', 'blackroot/caravan-stage.mjs',
    'blackroot/canon/way03-3.4.json', 'blackroot/millmere-layout.mjs',
    'blackroot/millmere-scene.mjs', 'blackroot/millmere-visit.mjs',
    'blackroot/millmere-art.mjs', 'blackroot/canon/millmere-3.0.json',
    'blackroot/native-world-receipt.mjs')


class PackagedOfflineGameTests(unittest.TestCase):
    def fixture(self, change=None, manifest_change=None, extra=None, duplicate=False):
        # The new exported files are explicit so the partial-export regressions
        # still fail if either required-resource entry is accidentally removed.
        files = {name: name.encode() for name in (*preview.HUB_FILES, *WAY02_FILES, *REEDBANK_FILES, *NEW_WORLD_FILES)}
        files['_expo/static/js/web/entry-example.js'] = b'game'
        manifest = {'version': 1, 'sourceFingerprint': 'a' * 64,
                    'files': [{'path': name, 'bytes': len(data),
                               'sha256': hashlib.sha256(data).hexdigest()}
                              for name, data in sorted(files.items())]}
        if manifest_change:
            manifest_change(manifest, files)
        expected = json.dumps(manifest).encode()
        if change:
            change(files)
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, 'w') as archive:
            for name, data in files.items():
                archive.writestr(preview.OFFLINE_PREFIX + name, data)
            archive.writestr(preview.OFFLINE_PREFIX + 'offline-manifest.json', expected)
            if extra:
                archive.writestr(preview.OFFLINE_PREFIX + extra, b'extra')
            if duplicate:
                with warnings.catch_warnings():
                    warnings.simplefilter('ignore', UserWarning)
                    archive.writestr(preview.OFFLINE_PREFIX + 'blackroot/hub-scene.mjs', b'duplicate')
        return stream, expected

    def verify(self, fixture, different_manifest=False):
        stream, manifest = fixture
        with zipfile.ZipFile(stream) as archive:
            return preview.verify_offline_assets(archive, manifest + b' ' if different_manifest else manifest)

    def test_complete_source_matched_archive(self):
        proof = self.verify(self.fixture())
        self.assertEqual(proof['status'], 'passed')
        self.assertEqual(proof['fileCount'], len(preview.HUB_FILES | set(WAY02_FILES) | set(REEDBANK_FILES) | set(NEW_WORLD_FILES)) + 1)
        self.assertEqual(proof['sourceFingerprint'], 'a' * 64)

    def test_stale_manifest_fails(self):
        with self.assertRaisesRegex(ValueError, 'manifest differs'):
            self.verify(self.fixture(), different_manifest=True)

    def test_missing_hub_asset_fails_even_if_manifest_is_consistent(self):
        def remove(manifest, files):
            name = 'blackroot/hub-scene.mjs'
            del files[name]
            manifest['files'] = [item for item in manifest['files'] if item['path'] != name]
        with self.assertRaisesRegex(ValueError, 'Missing required 3D settlement'):
            self.verify(self.fixture(manifest_change=remove))

    def test_partial_burrow_vertical_slice_fails_even_with_consistent_manifest(self):
        for name in ('blackroot/hub-navigation.mjs', 'blackroot/hub-navigation-data.mjs',
                     'blackroot/burrow-district-map.mjs', 'blackroot/market-display.mjs', 'blackroot/burrow-water.mjs', 'blackroot/burrow-architecture.mjs',
                     'blackroot/cinematic-timeline.mjs', 'blackroot/canal-road-environment.mjs',
                     'blackroot/canal-road-channel.mjs'):
            with self.subTest(resource=name):
                def remove(manifest, files):
                    del files[name]
                    manifest['files'] = [item for item in manifest['files'] if item['path'] != name]
                with self.assertRaisesRegex(ValueError, 'Missing required 3D settlement resources'):
                    self.verify(self.fixture(manifest_change=remove))

    def test_same_size_tampering_fails(self):
        def change(files):
            name = 'blackroot/hub-scene.mjs'
            files[name] = b'x' * len(files[name])
        with self.assertRaisesRegex(ValueError, 'hash mismatch'):
            self.verify(self.fixture(change=change))

    def test_partial_latchford_export_fails_even_with_consistent_manifest(self):
        for name in ('blackroot/canon/latchford-3.0.json',
                     'blackroot/latchford-layout.mjs', 'blackroot/latchford-scene.mjs'):
            with self.subTest(resource=name):
                def remove(manifest, files):
                    del files[name]
                    manifest['files'] = [item for item in manifest['files'] if item['path'] != name]
                with self.assertRaisesRegex(ValueError, 'Missing required 3D settlement'):
                    self.verify(self.fixture(manifest_change=remove))

    def test_partial_way02_export_fails_even_with_consistent_manifest(self):
        for name in WAY02_FILES:
            with self.subTest(resource=name):
                def remove(manifest, files):
                    del files[name]
                    manifest['files'] = [item for item in manifest['files'] if item['path'] != name]
                with self.assertRaisesRegex(ValueError, 'Missing required 3D settlement') as caught:
                    self.verify(self.fixture(manifest_change=remove))
                self.assertIn(name, str(caught.exception))

    def test_empty_way02_resource_fails_even_with_matching_hash_and_manifest(self):
        for name in WAY02_FILES:
            with self.subTest(resource=name):
                def empty(manifest, files):
                    files[name] = b''
                    item = next(item for item in manifest['files'] if item['path'] == name)
                    item.update(bytes=0, sha256=hashlib.sha256(b'').hexdigest())
                with self.assertRaisesRegex(ValueError, 'Empty required 3D settlement'):
                    self.verify(self.fixture(manifest_change=empty))

    def test_same_size_way02_tampering_fails_against_source_export(self):
        for name in WAY02_FILES:
            with self.subTest(resource=name):
                def change(files):
                    files[name] = b'x' * len(files[name])
                with self.assertRaisesRegex(ValueError, 'hash mismatch') as caught:
                    self.verify(self.fixture(change=change))
                self.assertIn(name, str(caught.exception))

    def test_missing_or_extra_packaged_file_fails(self):
        with self.assertRaisesRegex(ValueError, 'inventory differs'):
            self.verify(self.fixture(change=lambda files: files.pop('blackroot/hub-layout.mjs')))
        with self.assertRaisesRegex(ValueError, 'inventory differs'):
            self.verify(self.fixture(extra='unexpected.js'))

    def test_partial_reedbank_export_fails_even_with_consistent_manifest(self):
        for name in REEDBANK_FILES:
            with self.subTest(resource=name):
                def remove(manifest, files):
                    del files[name]
                    manifest['files'] = [item for item in manifest['files'] if item['path'] != name]
                with self.assertRaisesRegex(ValueError, 'Missing required 3D settlement') as caught:
                    self.verify(self.fixture(manifest_change=remove))
                self.assertIn(name, str(caught.exception))

    def test_empty_reedbank_resource_fails_even_with_matching_hash_and_manifest(self):
        for name in REEDBANK_FILES:
            with self.subTest(resource=name):
                def empty(manifest, files):
                    files[name] = b''
                    item = next(item for item in manifest['files'] if item['path'] == name)
                    item.update(bytes=0, sha256=hashlib.sha256(b'').hexdigest())
                with self.assertRaisesRegex(ValueError, 'Empty required 3D settlement'):
                    self.verify(self.fixture(manifest_change=empty))

    def test_same_size_reedbank_tampering_fails_against_source_export(self):
        for name in REEDBANK_FILES:
            with self.subTest(resource=name):
                def change(files):
                    files[name] = b'x' * len(files[name])
                with self.assertRaisesRegex(ValueError, 'hash mismatch') as caught:
                    self.verify(self.fixture(change=change))
                self.assertIn(name, str(caught.exception))

    def test_partial_new_world_export_fails_even_with_consistent_manifest(self):
        for name in NEW_WORLD_FILES:
            with self.subTest(resource=name):
                def remove(manifest, files):
                    del files[name]
                    manifest['files'] = [item for item in manifest['files'] if item['path'] != name]
                with self.assertRaisesRegex(ValueError, 'Missing required 3D settlement') as caught:
                    self.verify(self.fixture(manifest_change=remove))
                self.assertIn(name, str(caught.exception))

    def test_empty_new_world_module_fails_even_with_matching_manifest(self):
        for name in NEW_WORLD_FILES:
            with self.subTest(resource=name):
                def empty(manifest, files):
                    files[name] = b''
                    item = next(item for item in manifest['files'] if item['path'] == name)
                    item.update(bytes=0, sha256=hashlib.sha256(b'').hexdigest())
                with self.assertRaisesRegex(ValueError, 'Empty required 3D settlement'):
                    self.verify(self.fixture(manifest_change=empty))

    def test_same_size_new_world_module_tampering_fails(self):
        for name in NEW_WORLD_FILES:
            with self.subTest(resource=name):
                def change(files):
                    files[name] = b'x' * len(files[name])
                with self.assertRaisesRegex(ValueError, 'hash mismatch') as caught:
                    self.verify(self.fixture(change=change))
                self.assertIn(name, str(caught.exception))

    def test_ravine_and_crossing_must_reach_the_apk(self):
        for name in ('blackroot/root-ravine.mjs', 'blackroot/guided-crossing.mjs'):
            with self.subTest(resource=name):
                with self.assertRaisesRegex(ValueError, 'inventory differs'):
                    self.verify(self.fixture(change=lambda files: files.pop(name)))

    def test_duplicate_zip_entry_fails(self):
        with self.assertRaisesRegex(ValueError, 'Duplicate packaged'):
            self.verify(self.fixture(duplicate=True))

    def test_traversal_in_manifest_fails(self):
        def change(manifest, files):
            manifest['files'][0]['path'] = '../escape'
        with self.assertRaisesRegex(ValueError, 'Invalid or duplicate'):
            self.verify(self.fixture(manifest_change=change))


if __name__ == '__main__':
    unittest.main()
