"""Build the Apps and Events publisher for the Claude Code host check."""
import hashlib
import json
import platform
import shutil
import subprocess
import tempfile
from pathlib import Path

ADAPTER = Path(__file__).resolve().parents[1]
EVENTS = ADAPTER.parents[1] / 'events/claude-code'


def put(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value))


def platform_key():
    os_name = {'Darwin': 'darwin', 'Linux': 'linux', 'Windows': 'win32'}[platform.system()]
    cpu = 'arm64' if platform.machine().lower() in ('arm64', 'aarch64') else 'x64'
    return os_name + '-' + ('x64' if os_name == 'win32' else cpu)


def fixture(plugin, helper=None, endpoint=None):
    plugin.mkdir(parents=True, exist_ok=True)
    manifest = dict(name=plugin.name, version='1.0.0', description='Loopback app fixture',
                    author={'name': 'Fixture'}, license='Apache-2.0')
    if endpoint:
        manifest['mcpServers'] = {'charts': {'type': 'http', 'url': endpoint}}
    put(plugin / '.claude-plugin/plugin.json', manifest)
    shutil.copyfile(ADAPTER / 'bundle/README.md', plugin / 'README.md')

    # Stage the same inputs as a release, restricted to the platform under
    # test. The validation-only mode ships just the hooks and no executable.
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        source, assets = root / 'source', root / 'assets'
        cli = ADAPTER.parents[2] / 'examples/plugin-with-polyfill'
        (source / 'examples/plugin-with-polyfill/claude-code').mkdir(parents=True)
        assets.mkdir()
        for adapter in [ADAPTER, EVENTS]:
            target = source / 'polyfills' / adapter.parent.name / 'claude-code'
            bundle = json.loads((adapter / 'bundle-manifest.json').read_text())
            for item in bundle['files']:
                if 'from' in item:
                    dest = target / item['from']
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(adapter / item['from'], dest)
            if adapter == ADAPTER:
                binaries = [f for f in bundle['files'] if 'url' in f and Path(f['to']).parent.name == platform_key()]
                bundle['files'] = [f for f in bundle['files'] if 'from' in f]
                if helper:
                    asset, = binaries
                    dest = root / 'stage' / asset['to']
                    dest.parent.mkdir(parents=True)
                    shutil.copyfile(helper, dest)
                    subprocess.run(['node', adapter / 'package/bundle-assets.mjs', adapter / 'bundle-manifest.json',
                                    root / 'stage', assets, bundle['version']], check=True)
                    stamped = json.loads((assets / 'bundle-manifest.json').read_text())
                    file, = [f for f in stamped['files'] if f.get('url') == asset['url']]
                    assert file['sha256'] == hashlib.sha256(helper.read_bytes()).hexdigest()
                    bundle['files'].append(file)
            put(target / 'bundle-manifest.json', bundle)

        def run(*args):
            return subprocess.check_output(args, cwd=root, text=True, timeout=60)

        put(root / 'package.json', {'private': True})
        archive, = json.loads(run('npm', 'pack', cli, '--ignore-scripts', '--offline', '--json'))
        run('npm', 'install', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', root / archive['filename'])
        installer = root / 'node_modules/.bin/agentpolyfill'
        flags = ['--plugin', plugin, '--from', source, '--assets', assets, '--host', 'claude-code']
        run(installer, 'add', 'apps', 'events', *flags)
        run(installer, 'check', *flags)
        if helper:
            installed = plugin / 'vendor/apps' / asset['to']
            assert installed.read_bytes() == helper.read_bytes() and installed.stat().st_mode & 0o111
        print('The packed CLI bundled Apps and Events and verified the installed files.', flush=True)
