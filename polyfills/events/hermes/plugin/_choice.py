"""Hermes consent for bundled Events."""
from ._bundle_choice import UNAVAILABLE, interactive, notice, turn_callback
from . import _bundle_choice


def pick(ctx, owner, slash):
    from ._bundled import EVENTS
    return _bundle_choice.pick(ctx, EVENTS.question_for(owner), slash)
