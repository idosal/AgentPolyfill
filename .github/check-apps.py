"""Exercise shipped Apps in a clean standalone install and in a publisher."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

REPO = Path(__file__).resolve().parents[1]
ADAPTER = REPO / 'polyfills/apps/claude-code'
VERSION = '0.1.9'
NAME = 'mcp-apps-cli'


def read(path):
    return json.loads(path.read_text())


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verify_files(base, archive=None):
    manifest = read(ADAPTER / 'bundle-manifest.json')
    assert manifest['version'] == VERSION
    helpers = [e for e in manifest['files'] if 'url' in e]
    assert len(helpers) == 5
    for entry in helpers:
        path = base / entry['to']
        data = path.read_bytes()
        assert len(data) == entry['size'] and digest(data) == entry['sha256'], path
        if archive is not None:
            assert archive.read(NAME + '/' + entry['to']) == data, path
        else:
            assert os.access(path, os.X_OK), path
        print(entry['to'], len(data), digest(data), flush=True)


def standalone(root):
    env = dict(os.environ, HOME=str(root), CLAUDE_CONFIG_DIR=str(root / '.claude'),
               CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL='1', GIT_TERMINAL_PROMPT='0')
    market = read(REPO / '.claude-plugin/marketplace.json')
    source, = [p['source'] for p in market['plugins'] if p['name'] == NAME]
    assert source['url'] == f'https://github.com/idosal/AgentPolyfill/releases/download/{NAME}-v{VERSION}/{NAME}-{VERSION}.zip'
    archive = root / 'plugin.zip'
    subprocess.run(['curl', '-fsSL', '--retry', '3', '--proto', '=https', source['url'], '-o', archive], check=True)
    assert digest(archive.read_bytes()) == source['sha256']
    print('Marketplace ZIP', source['sha256'], flush=True)
    def plugin(*args):
        return subprocess.check_output(['claude','plugin',*args], cwd=root, env=env, text=True, timeout=210)
    print(plugin('install', NAME, '--marketplace', 'idosal/AgentPolyfill'))
    key = NAME + '@' + market['name']
    row, = [p for p in json.loads(plugin('list', '--json')) if p['id'] == key]
    assert row['enabled']
    target = Path(row['installPath']).resolve()
    assert root.resolve() in target.parents
    assert read(target / '.claude-plugin/plugin.json')['version'] == VERSION
    with ZipFile(archive) as zipped:
        verify_files(target, zipped)
    print(plugin('uninstall', key))
    assert not any(p['id'] == key for p in json.loads(plugin('list', '--json')))
    print('Confirmed public marketplace install, five ZIP helpers and removal.')


def render(root):
    sys.path.insert(0, str(ADAPTER / 'test'))
    spec = importlib.util.spec_from_file_location('chart', ADAPTER / 'test/bundled-host.py')
    chart = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(chart)

    def published(plugin, _binary, endpoint):
        chart.put(plugin / '.claude-plugin/plugin.json', dict(name=plugin.name, version='1.0.0',
                  description='Local chart', author={'name': 'Fixture'}, license='Apache-2.0',
                  mcpServers={'charts': {'type':'http','url':endpoint}}))
        shutil.copyfile(ADAPTER / 'bundle/README.md', plugin / 'README.md')
        cli = os.environ['PUBLISHED_CLI']
        upgrade = os.environ.get('UPGRADE') == '1'
        if upgrade:
            old = root / 'agentpolyfill-0.2.0.tgz'
            subprocess.run(['curl', '-fsSL', '--retry', '3', '--proto', '=https',
                            'https://github.com/idosal/AgentPolyfill/releases/download/cli-v0.2.0/agentpolyfill-0.2.0.tgz', '-o', old], check=True)
            assert digest(old.read_bytes()) == '7a5d5fbc9f2682f864e47971ba9afb8930e41d54e8b0857aded204a7f489445b'
            prior = root / 'previous-cli'
            prior.mkdir()
            (prior / 'package.json').write_text('{"private":true}')
            subprocess.run(['npm', 'install', '--ignore-scripts', '--no-audit', '--no-fund', str(old)], cwd=prior, check=True, timeout=90)
            subprocess.run([prior / 'node_modules/.bin/agentpolyfill', 'add', 'apps', 'events'], cwd=plugin, check=True, timeout=360)
            assert '0.1.8' in (plugin / 'vendor/apps/hooks/release.ts').read_text()
            subprocess.run([cli, 'update'], cwd=plugin, check=True, timeout=360)
        else:
            subprocess.run([cli, 'add', 'apps', 'events'], cwd=plugin, check=True, timeout=360)
        subprocess.run([cli, 'check'], cwd=plugin, check=True, timeout=360)
        assert VERSION in (plugin / 'vendor/apps/hooks/release.ts').read_text()
        print('0.2.0 to 0.2.1 upgrade' if upgrade else 'Fresh 0.2.1 install', flush=True)
        verify_files(plugin / 'vendor/apps')

    # Keep the existing live Claude terminal, MCP server, model fixture and
    # render assertions. Only the publisher setup now uses the public CLI.
    chart.fixture = published
    chart.run(root, None)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['marketplace','render'])
    with TemporaryDirectory(prefix='ap-', dir='/tmp') as temp:
        (standalone if parser.parse_args().mode == 'marketplace' else render)(Path(temp))
