"""Regression checks for the Apps publisher release gate. No fixture binary is executed."""
import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'package'))
from verify_publisher import ADAPTER, check_archive, digest, helpers, read, verify


class PublisherRelease(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.dist = self.root / 'dist'
        self.dist.mkdir()
        self.manifest = read(ADAPTER / 'bundle-manifest.json')
        self.version = self.manifest['version']
        path = self.dist / f'mcp-apps-cli-{self.version}.zip'
        with ZipFile(path, 'w') as archive:
            for entry in self.manifest['files']:
                if 'url' not in entry:
                    continue
                name = entry['url'].split('/')[-1]
                data = b'non-executable fixture for ' + name.encode()
                entry.update(size=len(data), sha256=digest(data))
                (self.dist / name).write_bytes(data)
                archive.writestr('mcp-apps-cli/' + entry['to'], data)
        (self.dist / 'marketplace-entry.json').write_text(json.dumps({'source': {'sha256': digest(path.read_bytes())}}))
        (self.dist / 'bundle-manifest.json').write_text(json.dumps(self.manifest))

    def test_pack_install_refresh_and_remove(self):
        verify(self.root, self.dist)

    def test_incomplete_or_misdirected_release(self):
        for change in [dict(sha256=None), dict(size=1), dict(mode='644'), dict(url='https://example.invalid/helper')]:
            manifest = copy.deepcopy(self.manifest)
            next(f for f in manifest['files'] if 'url' in f).update(change)
            with self.assertRaises(ValueError):
                helpers(manifest, self.version)
        self.manifest['files'].pop()
        with self.assertRaises(ValueError):
            helpers(self.manifest, self.version)

    def test_loose_asset_must_match_archive_even_if_restamped(self):
        entries = helpers(self.manifest, self.version)
        name, item = next(iter(entries.items()))
        (self.dist / name).write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'Wrong bytes'):
            check_archive(self.dist, entries, self.version)
        item.update(size=7, sha256=digest(b'changed'))
        with self.assertRaisesRegex(ValueError, 'differ'):
            check_archive(self.dist, entries, self.version)


if __name__ == '__main__':
    unittest.main()
