"""Local Hermes consent pickers for a bundled publisher."""
import sys

UNAVAILABLE = object()


def interactive(ctx, key):
    try:
        from approval import context
        from gateway.session_context import bound_session_env
        from ._servers import approvals_bypassed
        surface = ctx.session_surface() or bound_session_env("HERMES_SESSION_SOURCE")
        if (surface not in ("cli", "tui", "desktop", "local") or ctx.in_delegated_child()
                or ctx.fork_origin() or ctx.turn_origin() or approvals_bypassed(key)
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
    question = f"Turn on Events for {owner} so its watched servers can wake this session?"
    choices = ["Not now", "Turn on"]
    if slash:
        from hermes_cli.plugin_choices import asker_bound
        if not asker_bound():
            return UNAVAILABLE
        answer = ctx.ask_choice(question, choices)
        return answer == choices[1]
    from tools.mcp.elicitation_form import current_form_asker
    ask = current_form_asker()
    if not ask:
        return UNAVAILABLE
    result = ask([{"qid": "q0", "question": question, "choices": choices,
                   "choices_offered": choices, "multi_select": False}])
    if isinstance(result, dict):
        if result.get("outcome") == "cancelled":
            return False
        if result.get("outcome") == "submitted":
            answer = result.get("answers", {}).get("q0")
            if answer in choices:
                return answer == choices[1]
    return UNAVAILABLE
