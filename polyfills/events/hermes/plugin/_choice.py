"""Local Hermes consent pickers for a bundled publisher."""
import sys

UNAVAILABLE = object()


def interactive(ctx, key, *, choosing=True):
    try:
        from approval import context
        from gateway.session_context import bound_session_env
        from ._servers import approvals_bypassed
        surface = ctx.session_surface() or bound_session_env("HERMES_SESSION_SOURCE")
        if (surface not in ("cli", "tui", "desktop", "local") or ctx.in_delegated_child()
                or ctx.fork_origin() or ctx.turn_origin() or (choosing and approvals_bypassed(key))
                or context._is_single_query_approval_context() or context._is_cron_approval_context()):
            return False
        if context.is_viewer_turn_with_approver() or ctx.session_viewers():
            return True
        server = sys.modules.get("tui_gateway.server")
        if server is not None:
            from tui_gateway import server_requests
            session = server._session_for_key(context.get_current_session_key(default=""))
            if session:
                transport = session.get("transport")
                peers = transport.transports() if hasattr(transport, "transports") else [transport]
                if any(server_requests.answers_requests(peer) for peer in peers):
                    return True
        return surface == "cli" and context._is_interactive_cli() and sys.stdin.isatty()
    except Exception:
        return False


def pick(ctx, owner, slash):
    question = (f"Turn on Events for {owner}? {owner}'s servers can then notify Hermes (for example when a job "
                f"finishes), and Hermes starts a turn in this session when they do. Change your answer with /{owner}-events.")
    choices = ["Not now", "Turn on"]
    if slash:
        from hermes_cli.plugin_choices import asker_bound
        if not asker_bound():
            return UNAVAILABLE
        answer = ctx.ask_choice(question, choices)
        return answer == choices[1] if answer in choices else UNAVAILABLE
    # Hermes binds the agent for the whole turn, including pre_llm_call. Its
    # clarify callback renders directly in the client, before model inference.
    ask = turn_callback("clarify_callback")
    if ask is None:
        try:
            from tools.mcp.elicitation_form import current_form_asker
        except ImportError:
            return UNAVAILABLE
        ask = current_form_asker()
        if ask is None:
            return UNAVAILABLE
    result = ask([{"qid": "q0", "question": question, "choices": choices,
                   "choices_offered": choices, "multi_select": False}])
    if isinstance(result, dict) and result.get("outcome") == "submitted":
        answer = result.get("answers", {}).get("q0")
        if answer in choices:
            return answer == choices[1]
    return UNAVAILABLE


def turn_callback(name):
    try:
        from agent.subagent_lifecycle import get_active_subagent_parent
        return getattr(get_active_subagent_parent(), name, None)
    except ImportError:
        return None


def notice(ctx, text):
    try:
        show = turn_callback("notice_callback")
        if show is not None:
            from agent.credits_tracker import AgentNotice
            show(AgentNotice(text=text))
            return True
        posted = ctx.post_message(text)
        return posted.ok and posted.result.get("delivered", True)
    except (AttributeError, ImportError, OSError, RuntimeError, ValueError):
        return False
