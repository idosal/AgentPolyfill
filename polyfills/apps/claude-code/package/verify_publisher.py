"""Check the packaged publisher before releasing Apps or the npm CLI."""
import argparse
import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile

ADAPTER = Path(__file__).resolve().parents[1]
REPO = ADAPTER.parents[2]
CLI = REPO / 'examples/plugin-with-polyfill'
PLATFORMS = ('darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64', 'win32-x64')


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def digest(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def helpers(manifest, version):
    require((manifest['extension'], manifest['host'], manifest['version']) == ('apps', 'claude-code', version),
            'Apps manifest does not match the Claude Code plugin')
    files = [entry for entry in manifest['files'] if 'url' in entry]
    require(len(files) == len(PLATFORMS), 'Expected exactly five release helpers')
    base = f'https://github.com/idosal/AgentPolyfill/releases/download/mcp-apps-cli-v{version}/'
    result = {}
    for platform in PLATFORMS:
        suffix = '.exe' if platform == 'win32-x64' else ''
        name = f'mcp-apps-cli-helper-{platform}{suffix}'
        entry = next((f for f in files if f['url'] == base + name), None)
        require(entry and entry['to'] == f'helper/bin/{platform}/mcp-apps-cli-helper{suffix}'
                and entry.get('mode') == '755', f'Wrong release path or mode for {name}')
        sha = entry.get('sha256')
        require(isinstance(sha, str) and len(sha) == 64 and all(c in '0123456789abcdef' for c in sha)
                and type(entry.get('size')) is int and 1 < entry['size'] <= 67108864,
                f'{name} has no valid release digest and size. Merge the Apps marketplace update before tagging the CLI.')
        result[name] = entry
    return result


def check_bytes(data, entry):
    require(len(data) == entry['size'] and digest(data) == entry['sha256'], 'Wrong bytes for ' + entry['to'])


def check_archive(dist, entries, version):
    archive = dist / f'mcp-apps-cli-{version}.zip'
    source = read(dist / 'marketplace-entry.json')['source']
    require(source['sha256'] == digest(archive.read_bytes()), 'Marketplace ZIP digest mismatch')
    with ZipFile(archive) as zipped:
        for name, entry in entries.items():
            key = 'mcp-apps-cli/' + entry['to']
            require(zipped.namelist().count(key) == 1, 'Missing or duplicate ' + key)
            data = (dist / name).read_bytes()
            check_bytes(data, entry)
            require(zipped.read(key) == data, 'Marketplace and loose helper differ for ' + name)


def verify(root, dist=None, archive=None):
    version = read(ADAPTER / 'mod/.claude-plugin/plugin.json')['version']
    manifest = read((dist or ADAPTER) / 'bundle-manifest.json')
    entries = helpers(manifest, version)
    flags = []
    if dist:
        check_archive(dist, entries, version)
        # Rehearse the marketplace update without touching the checkout.
        source = root / 'source'
        (source / 'examples/plugin-with-polyfill/claude-code').mkdir(parents=True)
        for form in ('apps', 'events'):
            adapter = REPO / 'polyfills' / form / 'claude-code'
            target = source / 'polyfills' / form / 'claude-code'
            for item in read(adapter / 'bundle-manifest.json')['files']:
                if 'from' in item:
                    dest = target / item['from']
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(adapter / item['from'], dest)
            shutil.copyfile((dist if form == 'apps' else adapter) / 'bundle-manifest.json', target / 'bundle-manifest.json')
        flags = ['--from', source, '--assets', dist]
    else:
        package = read(CLI / 'package.json')
        revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=REPO, text=True).strip()
        require(package.get('setupRef') == revision, 'Expected a commit-pinned setup CLI')

    def run(*args, cwd=root):
        return subprocess.check_output(args, cwd=cwd, text=True, timeout=360)

    (root / 'package.json').write_text('{"private":true}')
    if archive is None:
        packed, = json.loads(run('npm', 'pack', CLI, '--offline', '--ignore-scripts', '--json'))
        archive = root / packed['filename']
    run('npm', 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', archive)
    if not dist:
        installed = read(root / 'node_modules/agentpolyfill/package.json')
        require(installed.get('setupRef') == revision and installed['version'] == package['version'],
                'Packed CLI has the wrong source or version')
    installer = root / 'node_modules/.bin/agentpolyfill'
    plugin = root / 'orchard'
    (plugin / '.claude-plugin').mkdir(parents=True)
    (plugin / '.claude-plugin/plugin.json').write_text('{"name":"orchard","version":"1.0.0"}')
    feed = dict(command='node', args=['${CLAUDE_PLUGIN_ROOT}/feed.mjs'])
    (plugin / '.mcp.json').write_text(json.dumps({'mcpServers': {'feed': feed}}))
    requests = root / 'requests'
    (plugin / 'feed.mjs').write_text('process.env.FIXTURE_LOG=' + json.dumps(str(requests)) + ';\n'
                                    + (CLI / 'test/real-hosts/publisher.mjs').read_text())

    def snapshot():
        return {p.relative_to(plugin): digest(p.read_bytes()) for p in plugin.rglob('*') if p.is_file()}

    before = snapshot()
    print(run(installer, 'add', '--auto', *flags, cwd=plugin), flush=True)
    report, = json.loads(run(installer, 'doctor', '--json', cwd=plugin))
    require(sorted(b['form'] for b in report['bundles']) == ['apps', 'events'] and
            all(b['discovery'] == 'automatic' and b['files'] == 'ok' for b in report['bundles']),
            'Automatic installation did not produce complete Apps and Events copies')
    for entry in entries.values():
        path = plugin / 'vendor/apps' / entry['to']
        check_bytes(path.read_bytes(), entry)
        require(path.stat().st_mode & 0o111, 'Helper is not executable: ' + entry['to'])
    installed = snapshot()
    run(installer, 'check', *flags, cwd=plugin)
    require('Everything matches' in run(installer, 'update', '--auto', '--check', *flags, cwd=plugin),
            'Automatic refresh proposed changes')
    require(snapshot() == installed, 'Refresh modified the plugin')
    require([json.loads(line)['method'] for line in requests.read_text().splitlines()] ==
            ['server/discover', 'tools/list'] * 2, 'Setup exceeded metadata-only discovery')
    run(installer, 'remove', 'all', *flags, cwd=plugin)
    require(snapshot() == before, 'Removing the bundles changed publisher files')
    print('Verified five helpers, automatic selection, refresh and removal using the packed CLI.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--staged', type=Path, help='Check the complete packaging output offline')
    mode.add_argument('--published', action='store_true', help='Use the CLI tag and download the published helpers')
    parser.add_argument('--archive', type=Path, help='Test the exact tarball that npm will publish')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        verify(Path(temp), args.staged.resolve() if args.staged else None,
               args.archive.resolve() if args.archive else None)
