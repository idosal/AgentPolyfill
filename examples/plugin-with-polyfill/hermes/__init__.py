"""An example Hermes plugin that offers its optional polyfills."""
from ._offer_polyfill import offer_polyfills


def register(ctx):
    offer_polyfills(ctx)
