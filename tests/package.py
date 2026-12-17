"""Verify the publishable archive, including licenses and the demo boundary."""
import json
import tarfile
import tomllib
from pathlib import Path

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / 'plugin.json').read_text())
package = tomllib.loads((root / 'Cargo.toml').read_text())['package']
assert manifest['version'] == package['version']
assert manifest['license'] == package['license'] == 'Apache-2.0'
name = f"xiaoyu.reset-planner-{package['version']}-x86_64-unknown-linux-gnu.tar.gz"
with tarfile.open(root / 'dist' / name, 'r:gz') as archive:
    names = {'plugin.json', 'assets/planner.html', 'bin/plugin', 'LICENSE', 'THIRD_PARTY_NOTICES.txt'}
    assert sorted(archive.getnames()) == sorted(names)
    assert all(item.isfile() for item in archive)
    files = {key: archive.extractfile(key).read() for key in names}
    for key in manifest['resources']:
        assert files[key] == (root / key).read_bytes()
    packaged = json.loads(files['plugin.json'])
    for key in ('version', 'name', 'publisher', 'license', 'engines', 'runtime'):
        assert packaged[key] == manifest[key], key
    assert b'acct_demo' not in files['assets/planner.html']
    assert b'acct_demo' in (root / 'dist/reset-planner-preview.html').read_bytes()
    for prefix in (b'/home/', b'/Users/', b'/root/', b'/github/workspace/', bytes(root) + b'/'):
        assert prefix not in files['bin/plugin'], prefix
print('PASS package contents, version, licenses, demo separation and build paths')
