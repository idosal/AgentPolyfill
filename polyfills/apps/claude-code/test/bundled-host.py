"""Run an installed Apps copy against scripted Messages and MCP endpoints on loopback."""
import argparse
import fcntl
import json
import os
import pty
import re
import select
import shutil
import signal
import struct
import subprocess
import tempfile
import termios
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from bundle_fixture import fixture, put

OWNER = 'chart-owner'
TOOLS = 'mcp__plugin_chart-owner_charts__'
TOOL = TOOLS + 'draw'
EVENT_TOOLS = {'list_event_types', 'watch_event', 'unwatch_event', 'list_watches', 'get_event', 'recent_events'}
URI = 'ui://charts/example'
KEY = 'sk-ant-local-chart-fixture-only'


# Only the tool result contains the series ID. A helper fetching the HTML
# without running the view cannot make the matching label request.
APP = """<!doctype html><title>Chart</title><div id="bar"></div><p id="label"></p>
<script>
let series;
const send = data => parent.postMessage({jsonrpc: "2.0", ...data}, "*");
addEventListener("message", ({source, data}) => {
  if (source !== parent || data?.jsonrpc !== "2.0") return;
  if (data.id === 1 && data.result) send({method: "ui/notifications/initialized"});
  if (data.id === 2 && data.result) {
    document.querySelector("#label").textContent = data.result.contents[0].text;
    send({id: 3, method: "tools/call", params: {name: "rescale", arguments: {series}}});
  }
  if (data.id === 3 && data.result?.content?.[0].text === "Rescaled")
    send({id: 4, method: "tools/call", params: {name: "refresh", arguments: {series}}});
  if (data.method !== "ui/notifications/tool-result") return;
  series = JSON.stringify(data.params).match(/series-[a-f0-9]{32}/)?.[0];
  if (!series) return;
  const bar = document.querySelector("#bar");
  bar.style.cssText = "width:120px;height:24px;background:#3875d7";
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (bar.getBoundingClientRect().width === 120)
      send({id: 2, method: "resources/read", params: {uri: "chart://labels/" + series}});
  }));
});
send({id: 1, method: "ui/initialize", params: {
  appInfo: {name: "chart", version: "1"}, appCapabilities: {}, protocolVersion: "2026-01-26"
}});
</script>"""


class Endpoint(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send(self, status, data=b'', mime='application/json', session=None):
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        if session:
            self.send_header('Mcp-Session-Id', session)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.send(405)

    def do_DELETE(self):
        self.send(200)

    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.path.split('?')[0] == '/v1/messages':
            return self.messages(req)
        if self.path != '/mcp':
            return self.send(404)
        method, params = req.get('method'), req.get('params', {})
        if 'id' not in req:
            return self.send(202)
        session = self.headers.get('Mcp-Session-Id')
        if method == 'initialize':
            session = str(uuid.uuid4())
            self.server.clients[session] = params['clientInfo']['name']
            result = dict(protocolVersion='2025-11-25', capabilities={'tools': {}, 'resources': {}},
                          serverInfo={'name': 'charts', 'version': '1'})
        elif method == 'tools/list':
            result = {'tools': [dict(name='draw', description='Show a chart.',
                                     inputSchema={'type': 'object', 'properties': {}},
                                     annotations={'readOnlyHint': True}, _meta={'ui': {'resourceUri': URI}}),
                                *(dict(name=name, description='Change the chart.',
                                       inputSchema={'type': 'object', 'properties': {'series': {'type': 'string'}}},
                                       annotations={'readOnlyHint': True}, _meta={'ui': {'visibility': visibility}})
                                  for name, visibility in (('rescale', ['model', 'app']), ('refresh', ['app'])))]}
        elif method == 'tools/call' and params['name'] == 'draw':
            self.server.called.set()
            result = {'content': [{'type': 'text', 'text': 'A chart for ' + self.server.series}]}
        elif method == 'tools/call' and params['name'] in ('rescale', 'refresh') and params['arguments'] == {'series': self.server.series}:
            self.server.app_calls[params['name']] = self.server.clients.get(session)
            result = {'content': [{'type': 'text', 'text': 'Rescaled' if params['name'] == 'rescale' else 'Refreshed'}]}
        elif method == 'resources/read' and params['uri'] == URI:
            if self.server.clients.get(session) == 'mcp-apps-cli':
                self.server.view_session = session
            result = {'contents': [{'uri': URI, 'mimeType': 'text/html;profile=mcp-app', 'text': APP}]}
        elif method == 'resources/read' and params['uri'] == 'chart://labels/' + self.server.series:
            if session and session == self.server.view_session:
                self.server.rendered.set()
            result = {'contents': [{'uri': params['uri'], 'mimeType': 'text/plain', 'text': 'One bar'}]}
        elif method == 'resources/list':
            result = {'resources': []}
        elif method == 'resources/templates/list':
            result = {'resourceTemplates': []}
        else:
            return self.send(200, json.dumps(dict(jsonrpc='2.0', id=req['id'],
                             error={'code': -32601, 'message': 'Method not found'})).encode())
        self.send(200, json.dumps(dict(jsonrpc='2.0', id=req['id'], result=result)).encode(), session=session)

    def messages(self, req):
        # Fixed local bytes take the normal engine tool-call path without a model.
        target = any(m.get('role') == 'user' and 'draw-chart' in str(m.get('content')) for m in req.get('messages', []))
        draw = target and not self.server.called.is_set()
        block = dict(type='tool_use', id='toolu_chart', name=TOOL, input={}) if draw else dict(type='text', text='Done.')
        reason = 'tool_use' if draw else 'end_turn'
        msg = dict(type='message', role='assistant', id='msg_chart', model=req.get('model', 'fixture'),
                   usage={'input_tokens': 2, 'output_tokens': 2}, content=[block], stop_reason=reason, stop_sequence=None)
        if not req.get('stream'):
            return self.send(200, json.dumps(msg).encode())
        delta = {'type': 'input_json_delta', 'partial_json': '{}'} if draw else {'type': 'text_delta', 'text': 'Done.'}
        events = [
            dict(type='message_start', message={**msg, 'content': [], 'stop_reason': None}),
            dict(type='content_block_start', index=0, content_block=block if draw else {'type': 'text', 'text': ''}),
            dict(type='content_block_delta', index=0, delta=delta), dict(type='content_block_stop', index=0),
            dict(type='message_delta', delta=dict(stop_reason=reason, stop_sequence=None), usage={'output_tokens': 2}),
            dict(type='message_stop'),
        ]
        self.send(200, ''.join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events).encode(), 'text/event-stream')


def run(root, binary):
    project = root / 'project'
    project.mkdir()
    config, home = root / 'config', root / 'home'
    home.mkdir()
    temp = root / 'tmp'
    temp.mkdir()
    with ThreadingHTTPServer(('127.0.0.1', 0), Endpoint) as server:
        server.clients, server.app_calls, server.called, server.rendered = {}, {}, threading.Event(), threading.Event()
        server.series = 'series-' + uuid.uuid4().hex
        server.view_session = None
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = 'http://127.0.0.1:' + str(server.server_port)
        env = dict(PATH=os.environ['PATH'], HOME=str(home), CLAUDE_CONFIG_DIR=str(config),
                   TMPDIR=str(temp), CLAUDE_CODE_TMPDIR=str(temp), BUN_RUNTIME_TRANSPILER_CACHE_PATH='0',
                   TERM='xterm-256color', SHELL='/bin/sh', ANTHROPIC_API_KEY=KEY, ANTHROPIC_BASE_URL=url,
                   MCP_EVENTS_RELAY='off', MCP_EVENTS_RUNTIME=shutil.which('node'), ENABLE_TOOL_SEARCH='false', DISABLE_AUTOUPDATER='1', DISABLE_TELEMETRY='1',
                   CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1', CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL='1',
                   HTTP_PROXY='http://127.0.0.1:1', HTTPS_PROXY='http://127.0.0.1:1', NO_PROXY='localhost,127.0.0.1', API_RETRY_MAX='0')
        native = Path(shutil.which('claude')).resolve()
        if native.parent.name == 'versions':
            version = home / '.local/share/claude/versions' / native.name
            version.parent.mkdir(parents=True)
            version.symlink_to(native)
            local = home / '.local/bin/claude'
            local.parent.mkdir(parents=True)
            local.symlink_to(version)
        put(config / '.claude.json', dict(hasCompletedOnboarding=True, theme='dark',
            customApiKeyResponses={'approved': [KEY[-20:]], 'rejected': []},
            projects={str(project): {'hasTrustDialogAccepted': True, 'hasCompletedProjectOnboarding': True}}))
        market = root / 'market'
        fixture(market / OWNER, binary, url + '/mcp')
        validate(market / OWNER, project, env)
        put(market / '.claude-plugin/marketplace.json', dict(name='local-apps', owner={'name': 'fixture'},
            plugins=[{'name': OWNER, 'source': './' + OWNER}]))
        for argv in (['marketplace', 'add', str(market)], ['install', OWNER + '@local-apps']):
            subprocess.run(['claude', 'plugin', *argv], cwd=project, env=env, timeout=45, check=True)
        terminal(root, env, project, server)
        server.shutdown()


def validate(plugin, cwd=None, env=None):
    report = subprocess.check_output(['claude', 'plugin', 'validate', '--json', str(plugin)], cwd=cwd, env=env)
    notes = [n for item in json.loads(report)['contents'] for n in item['notes'] if 'register-polyfills.ts hooks:' in n]
    assert len(notes) == 1 and notes[0].count('engine.*{}') == 1, notes
    print('Claude validated the Apps and Events hook module with one engine observer.', flush=True)


def terminal(root, env, project, server):
    log = root / 'host.log'
    pid, fd = pty.fork()
    if pid == 0:
        fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack('HHHH', 44, 140, 0, 0))
        os.chdir(project)
        os.execvpe('claude', ['claude', '--debug-file', str(log), '--model', 'sonnet', '--allowedTools', TOOL + ',' + TOOLS + 'rescale'], env)
    sent, asked, screen, trace = False, False, b'', ''
    try:
        deadline = time.monotonic() + 75
        while time.monotonic() < deadline:
            if select.select([fd], [], [], .15)[0]:
                data = os.read(fd, 65536)
                if not data:
                    break
                screen = (screen + data)[-4000:]
                if b'\x1b[6n' in data:
                    os.write(fd, b'\x1b[1;1R')
                if b'\x1b[c' in data:
                    os.write(fd, b'\x1b[?62;c')
            trace = log.read_text(errors='replace') if log.exists() else ''
            registered = set(re.findall(r'\$\.tool\.register \(' + OWNER + r'\): mcp__' + OWNER + r'__(\w+)', trace))
            if not sent and registered == EVENT_TOOLS and any((root / 'config/plugins/apps-claims').glob('*.claim.json')) and server.clients:
                os.write(fd, b'draw-chart')
                time.sleep(.2)
                os.write(fd, b'\r')
                sent = True
            # Claude Code asks the person before an app-only tool runs. The first choice allows it.
            words = re.sub(rb'\x1b\[[0-9;?]*[A-Za-z]|\s', b'', screen)
            if not asked and b'wantstorunrefresh' in words and b'Allowit?' in words:
                assert 'refresh' not in server.app_calls, 'the app-only tool ran before the person allowed it'
                time.sleep(.5)
                os.write(fd, b'\r')
                asked = True
            if sent and server.called.is_set() and server.rendered.is_set() and len(server.app_calls) == 2:
                assert registered == EVENT_TOOLS, registered
                assert 'mcp-apps-cli-helper' in trace, 'no renderer binary in the installed host trace'
                # A tool the model can call too goes through Claude Code, and one for the app alone goes from the helper.
                assert asked and server.app_calls['rescale'] != 'mcp-apps-cli' == server.app_calls['refresh'], server.app_calls
                print("Claude called draw. The installed app used the result to lay out its bar and request the matching label. "
                      "Then it called a tool through Claude Code and, once allowed, an app-only one.")
                return
        detail = [l[-280:] for l in trace.splitlines() if OWNER in l or 'mcp-apps-cli' in l or 'error' in l.lower()]
        raise AssertionError(f'called={server.called.is_set()} helperRead={bool(server.view_session)} appRead={server.rendered.is_set()} appCalls={server.app_calls} '
                             f'clients={server.clients}\n' + '\n'.join(detail[-20:]) + '\n' + repr(screen[-600:]))
    finally:
        os.close(fd)
        try:
            os.killpg(pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        for _ in range(40):
            if os.waitpid(pid, os.WNOHANG)[0]:
                break
            time.sleep(.05)
        else:
            os.killpg(pid, signal.SIGKILL)
            os.waitpid(pid, 0)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--helper', type=Path, help='the native release helper for this machine')
    mode.add_argument('--validate', action='store_true', help='only assemble and validate the two-family plugin')
    args = parser.parse_args()
    # The helper's Unix socket is in the session's temporary folder, and a socket path is at most about 100 bytes.
    short = '/tmp' if os.path.isdir('/tmp') else None
    with tempfile.TemporaryDirectory(prefix='apps-', dir=short) as tmp:
        root = Path(tmp).resolve()
        if args.validate:
            fixture(root / OWNER)
            validate(root / OWNER)
        else:
            run(root, args.helper.resolve(strict=True))
