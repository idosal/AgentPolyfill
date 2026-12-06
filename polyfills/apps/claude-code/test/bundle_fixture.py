"""Assemble a Claude plugin directly from the two adapter manifests."""
import hashlib
import json
import platform
import shutil
from pathlib import Path

ADAPTER = Path(__file__).resolve().parents[1]
EVENTS = ADAPTER.parents[1] / 'events/claude-code'


def put(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value))


def install_copy(plugin, adapter, helper=None):
    manifest = json.loads((adapter / 'bundle-manifest.json').read_text())
    folder = plugin / manifest['folder']
    for item in manifest['files']:
        dest = folder / item['to']
        if 'url' in item:
            # Leave release assets absent unless exercising the native helper.
            if not helper or dest.parent.name != platform_key():
                continue
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(helper, dest)
            dest.chmod(0o755)
        else:
            source = adapter / item['from']
            assert hashlib.sha256(source.read_bytes()).hexdigest() == item['sha256'], source
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, dest)
    return manifest['entry']['claudeHook']['file'].replace('{folder}', manifest['folder'])


def platform_key():
    os_name = {'Darwin': 'darwin', 'Linux': 'linux', 'Windows': 'win32'}[platform.system()]
    cpu = 'arm64' if platform.machine().lower() in ('arm64', 'aarch64') else 'x64'
    return os_name + '-' + ('x64' if os_name == 'win32' else cpu)


def fixture(plugin, helper=None, endpoint=None):
    entries = [install_copy(plugin, adapter, helper) for adapter in (ADAPTER, EVENTS)]
    manifest = {'name': plugin.name, 'version': '1.0.0', 'description': 'Loopback app fixture'}
    manifest.update(author={'name': 'Fixture'}, license='Apache-2.0')
    shutil.copyfile(ADAPTER / 'bundle/README.md', plugin / 'README.md')
    if endpoint:
        manifest['mcpServers'] = {'charts': {'type': 'http', 'url': endpoint}}
    put(plugin / '.claude-plugin/plugin.json', manifest)
    put(plugin / 'hooks/hooks.json', {'modules': ['./register.ts']})
    imports = [f"import {{ registerHooks as {name}, sessionPlugins as {name}Plugins }} from '../{Path(file).with_suffix('')}'"
               for name, file in zip(('apps', 'events'), entries)]
    (plugin / 'hooks/register.ts').write_text('\n'.join(imports) + """
import type { On } from 'claude-code'
export function register(on: On) {
  apps(on)
  events(on)
  on('engine.*', {}, (_, e, next) => {
    if (next.is('engine.create', e)) {
      appsPlugins(e.plugins)
      eventsPlugins(e.plugins)
    }
    return next(e)
  })
}
""")
