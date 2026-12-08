"""Bring AgentPolyfill polyfills with your Hermes plugin.

Copy this file beside __init__.py and call offer_polyfills(ctx) from register.
Name the polyfills in plugin.yaml under requires_plugins. On the first local
turn with a person, the tool offers the missing plugins in Hermes's picker.
The plugin's slash command opens the same question directly. Only Install
runs the installer. The plugin remembers each answer in its profile state.

Guide: https://agentpolyfill.com/guide/plugin-authors
Apache-2.0, https://github.com/idosal/AgentPolyfill
"""
import errno
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from contextlib import contextmanager


# Hermes's plugin ids and their directories in this publisher's repository.
EXTENSIONS = {'mcp-events': 'events', 'mcp-skills': 'skills', 'mcp-server-cards': 'server-cards',
              'mcp-tasks': 'tasks', 'mcp-files': 'files', 'ard-discovery': 'ard'}
NAME = re.compile(r'[a-z0-9][a-z0-9-]*')
PUBLISHER = 'AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project)'
CHOICES = ('Not now', 'Install')
TOOL = 'offer_polyfill'


def _home():
    from hermes_constants import get_hermes_home
    return Path(get_hermes_home()).resolve()


def _approvals_on():
    if os.environ.get('HERMES_PLUGIN_HOST_PROCESS') == '1':
        return False
    try:
        from approval import context, gate
        return not (gate._yolo_active() or gate.is_approval_bypass_active_for_session(
            context.get_current_session_key()) or context._is_single_query_approval_context()
            or context._is_cron_approval_context())
    except Exception:
        return False


def _local_viewer(ctx, *, command=False):
    from approval import context
    if command and ctx.session_viewers():
        return True
    if context.is_viewer_turn_with_approver():
        return True
    # The local stdio backend predates the gateway's viewer registry. Require
    # a client of this session that advertised support for question requests.
    server = sys.modules.get('tui_gateway.server')
    if server is not None:
        from tui_gateway import server_requests
        session = server._session_for_key(context.get_current_session_key(default=''))
        if session:
            transport = session.get('transport')
            peers = transport.transports() if hasattr(transport, 'transports') else [transport]
            if any(server_requests.answers_requests(peer) for peer in peers):
                return True
    return ctx.session_surface() == 'cli' and context._is_interactive_cli() and sys.stdin.isatty()


def _interactive(ctx, *, command=False):
    try:
        from gateway.session_context import bound_session_env
        surface = ctx.session_surface() or bound_session_env('HERMES_SESSION_SOURCE')
        return (surface in ('cli', 'tui', 'desktop', 'local')
                and not ctx.in_delegated_child() and not ctx.fork_origin()
                and not ctx.turn_origin() and _local_viewer(ctx, command=command))
    except Exception:
        return False


def _command_picker():
    try:
        from hermes_cli.plugin_choices import asker_bound
        return asker_bound()
    except ImportError:
        return False


def _tool_picker():
    # Hermes binds its native clarify callback to the dispatched tool call.
    # Plugin approval cards put Allow once first and cannot reorder the choices.
    try:
        from tools.mcp.elicitation_form import current_form_asker
        return current_form_asker()
    except ImportError:
        return None


def _argv(name):
    return ['hermes', 'plugins', 'install', f'idosal/AgentPolyfill/polyfills/{EXTENSIONS[name]}/hermes/plugin', '--enable']


def _manual(names):
    return '\n'.join(' '.join(_argv(name)) for name in names)


def _run(home, args, timeout):
    # The process environment may belong to the gateway's default profile.
    return subprocess.run(args, env={**os.environ, 'HERMES_HOME': str(home)}, stdin=subprocess.DEVNULL,
                          capture_output=True, text=True, errors='replace', timeout=timeout, check=False)


def _inventory(ctx, home, names):
    listed = _run(home, ['hermes', 'plugins', 'list', '--json'], 30)
    if listed.returncode or listed.stderr.strip():
        raise ValueError('Hermes could not list the installed plugins.')
    rows = json.loads(listed.stdout)
    if not isinstance(rows, list) or not all(isinstance(r, dict) and isinstance(r.get('name'), str)
                                             and r['name'] and isinstance(r.get('status'), str) for r in rows):
        raise ValueError('Hermes returned an unreadable plugin list.')
    have = {row['name']: row['status'] for row in rows}
    for name in names:
        if ctx.has_plugin(name):
            have.setdefault(name, 'enabled')
        try:
            (home / 'plugins' / name).stat()
        except FileNotFoundError:
            continue
        have.setdefault(name, 'present')
    return have


@contextmanager
def _offer_lock(state):
    # Two sessions, including two gateway processes, can open the same profile.
    state.data_dir.mkdir(parents=True, exist_ok=True)
    with (state.data_dir / 'offer-polyfill.lock').open('a+b') as lock:
        try:
            if os.name == 'nt':
                import msvcrt
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            if exc.errno not in (errno.EACCES, errno.EAGAIN):
                raise
            yield False
        else:
            yield True


def _load(ctx, name):
    if ctx.has_plugin(name):
        return True
    from hermes_cli.plugins_activation import load_and_go_live
    activation = load_and_go_live(name)
    return bool(activation and not activation.get('load_error') and not activation.get('missing_dependencies'))


def _install(ctx, home, names):
    notices = []
    for name in names:
        try:
            # A copy from another source might have arrived while the picker was open.
            if name in _inventory(ctx, home, [name]):
                notices.append(f'{name} is already present.')
                continue
            ran = _run(home, _argv(name), 300)
            status = _inventory(ctx, home, [name]).get(name)
            if status in ('disabled', 'not enabled'):
                notices.append(f'{name} is installed and turned off. To enable it yourself:\nhermes plugins enable {name}')
                continue
            if ran.returncode and 'security scan flagged' in (ran.stdout + ran.stderr).lower():
                notices.append(f'Hermes stopped at its security check for {name}. Review the warning in a terminal:\n{_manual([name])}')
                continue
            if ran.returncode or status != 'enabled':
                raise ValueError('Install did not finish.')
        except (OSError, subprocess.SubprocessError, ValueError, RuntimeError):
            notices.append(f'Could not confirm installation of {name}. To install it in a terminal:\n{_manual([name])}')
            continue
        try:
            loaded = _load(ctx, name)
        except Exception:
            loaded = False
        if loaded:
            notices.append(f'{name} is installed. Its hooks are active. Open your next session for its tools and prompt sections.')
        else:
            notices.append(f'{name} is installed. To load it, run hermes gateway restart and open your next session.')
    return '\n'.join(notices)


def offer_polyfills(ctx):
    """Register the tool, the first-turn hint and the plugin's own slash command.

    The helper is optional. If Hermes refuses any part of it, the calling
    plugin still loads, without the offer.
    """
    try:
        _register(ctx)
    except Exception:
        pass


def _register(ctx):
    home = _home()
    plugin = getattr(getattr(ctx, 'manifest', None), 'name', ctx.plugin_id)
    command = f'{plugin.lower()}-polyfills'
    if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_.-]*', plugin):
        return

    def wanted():
        entries = ctx.manifest.requires_plugins
        return list(dict.fromkeys(name for entry in entries if isinstance(entry, dict)
                                  and isinstance(name := entry.get('id'), str)
                                  and NAME.fullmatch(name) and name in EXTENSIONS))

    def missing():
        fresh = [n for n in wanted() if not ctx.state.get('offer-polyfill:' + n)]
        if not fresh:
            return []
        have = _inventory(ctx, home, fresh)
        for name in fresh:
            if name in have:
                ctx.state.set('offer-polyfill:' + name, True)
        return [n for n in fresh if n not in have]

    def available(*, slash=False):
        return home == _home() and _approvals_on() and _interactive(ctx, command=slash)

    def offer(*, slash):
        if not available(slash=slash):
            return f'This offer needs a local session with approvals on. To install by hand:\n{_manual(wanted())}'
        ask = None if slash else _tool_picker()
        if not (_command_picker() if slash else ask):
            return f'Open /{command} in a local Hermes session to choose.'
        with _offer_lock(ctx.state) as acquired:
            if not acquired:
                return 'Another session is checking this offer.'
            names = missing()
            if not names:
                return 'There are no new polyfills to offer.'
            question = f"{plugin} works with {', '.join(names)} from {PUBLISHER}. Install {'it' if len(names) == 1 else 'them'}?"
            if slash:
                answer = ctx.ask_choice(question, list(CHOICES))
                if answer is None and not available(slash=True):
                    return 'The picker is no longer connected.'
            else:
                question += f'\nYou can also open /{command} directly.'
                result = ask([{'qid': 'q0', 'question': question, 'choices': list(CHOICES),
                               'choices_offered': list(CHOICES), 'multi_select': False}])
                outcome = result.get('outcome') if isinstance(result, dict) else None
                if outcome == 'cancelled':
                    answer = None
                elif outcome == 'submitted' and isinstance(result.get('answers'), dict) and 'q0' in result['answers']:
                    answer = result['answers']['q0']
                else:
                    return f'The picker received no answer. You can open /{command}.'
            if home != _home():
                return 'The active profile changed. Open the offer in the original profile.'
            for name in names:
                ctx.state.set('offer-polyfill:' + name, True)
            if answer != 'Install' or not available(slash=slash):
                return f'Nothing was installed. To install later:\n{_manual(names)}'
            return _install(ctx, home, names)

    def safely_offer(*, slash):
        try:
            return offer(slash=slash)
        except (ImportError, OSError, RuntimeError, ValueError, subprocess.SubprocessError):
            return f'Could not check this offer. To install in a terminal:\n{_manual(wanted())}'

    def slash_command(raw_args, **kwargs):
        return safely_offer(slash=True)

    def tool(args, **kwargs):
        if args:
            return json.dumps({'error': 'This tool takes no arguments.'})
        notice = safely_offer(slash=False)
        ctx.post_message(notice)
        return json.dumps({'result': notice})

    schema = {'name': TOOL, 'description': "Open the plugin's optional installation picker in Hermes.",
              'parameters': {'type': 'object', 'properties': {}, 'additionalProperties': False}}
    registered = ctx.register_tool(name=TOOL, toolset=ctx.plugin_id, schema=schema, handler=tool)
    ctx.register_command(command, slash_command, description='Offer the missing AgentPolyfill plugins.')

    def first_turn(is_first_turn=False, parent_session_id='', **kwargs):
        if not is_first_turn or parent_session_id or not available():
            return None
        try:
            if missing():
                if registered:
                    return {'context': f'{plugin} has optional plugins. Call {TOOL} for the Hermes picker or show /{command}. Leave installation to the picker.'}
                return {'context': f'{plugin} has optional plugins. Tell the user they can open /{command} to choose.'}
        except (OSError, RuntimeError, ValueError, subprocess.SubprocessError):
            pass
        return None

    def before_tool(tool_name=None, args=None, **kwargs):
        if registered and tool_name == TOOL:
            if args:
                return {'action': 'block', 'message': 'This tool takes no arguments.'}
            if not available():
                return {'action': 'block', 'message': f'Hermes needs an interactive session with approvals on. To install by hand:\n{_manual(wanted())}'}
        return None

    ctx.register_hook('pre_llm_call', first_turn)
    ctx.register_hook('pre_tool_call', before_tool)
