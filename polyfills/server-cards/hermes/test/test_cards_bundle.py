"""Exercise the independently installed Python registrations and the shipped scoped helper."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from cards_fixture import EVENT_TEST, REPO, ROOT, install

sys.path.append(str(EVENT_TEST))
from bundle_fixture import native
from test_bundle import Context

sys.path.append(str(REPO / "tools/hermes"))
from card_fixture import CardFixture


class CardsBundles(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.enterContext(patch.dict(sys.modules, hermes_constants=SimpleNamespace(get_hermes_home=lambda: self.home)))
        self.loaded = set()
        self.listeners = []
        def subscribe(listener):
            self.listeners.append(listener)
            return lambda: self.listeners.remove(listener)
        self.manager = SimpleNamespace(home_path=self.home, full=False, on_plugin_loaded=subscribe,
                                       has_tui_message_injector=True, has_gateway_message_injector=False, _cli_ref=None)

    def owner(self, name, origins, *, saved=None, **options):
        root = install(self.home, name, origins, **options)
        ctx = Context(self.manager, name)
        ctx.has_plugin = self.loaded.__contains__
        if saved is not None:
            ctx.state.set("mcp-server-cards.bundle.enabled", saved)
        mod = native(root, "test_hermes_cards_" + name.replace(".", "_"))
        mod.register(ctx)
        self.addCleanup(ctx.unload)
        return ctx

    def description(self, ctx, domain, **extra):
        name, = [tool for tool in ctx.tools if tool.endswith("discover_mcp_servers")]
        return json.loads(ctx.tools[name]({"domain": domain, **extra}))

    def test_manifest_and_family_names(self):
        ctx = self.owner("weather.uk", ["https://docs.test"], events=True)
        family = self.manager._agentpolyfill_cards_v1.family
        manifest = json.loads((ROOT / "bundle-manifest.json").read_text())
        self.assertEqual(manifest["entry"]["runtime/__init__.py"]["pythonRegister"], family.python_register())
        self.assertEqual(manifest["settings"], {"ask": False, "lists": {"origins": {"max": 64, "kind": "origin"}}, "required": ["origins"]})
        files = {file["to"] for file in manifest["files"]}
        self.assertEqual(files, {"__init__.py", "_servers.py", "_portable.py", "_bundle_kit.py", "_bundle_choice.py",
                                 "describe.mjs", "version.json", "README.md", "LICENSE", "THIRD_PARTY_LICENSES.txt"})
        self.assertEqual((ROOT / "LICENSE").read_bytes(), (REPO / "LICENSE").read_bytes())
        marker = json.loads((ROOT / "bundle/version.json").read_text())
        self.assertEqual(marker, {"name": "mcp-cards-hermes", "version": manifest["version"]})
        digest = hashlib.sha256(b"weather.uk").hexdigest()[:32]
        self.assertIn("scx_" + digest + "_discover_mcp_servers", ctx.tools)
        self.assertEqual(set(ctx.commands), {"weather.uk-events", "weather.uk-cards"})
        self.assertEqual(len(ctx.tools), 7)
        member = self.manager._agentpolyfill_cards_v1.members["weather.uk"]
        self.assertEqual(member.state_folder, self.home / "bundled-cards/weather.uk")

    def test_only_declared_origins_and_no_configuration_access(self):
        owner = self.owner("alpha", ["https://docs.test"], events=True)
        folder = self.home / "plugins/alpha/mcp/lib"
        (folder / "events/bundle.json").write_text('{"origins":["https://events.test"]}')
        (self.home / "config.yaml").write_text('mcp_servers: {personal: {url: https://personal.test}}')
        member = self.manager._agentpolyfill_cards_v1.members["alpha"]
        servers = sys.modules[type(member).__module__ + "._servers"]
        with patch.object(servers, "raw_config", side_effect=AssertionError("personal config read")):
            for origin in ["https://personal.test", "https://events.test", "https://unlisted.test"]:
                result = self.description(owner, origin, folders=[str(folder / "events")], origins=[origin])
                self.assertEqual(result["error"], "This copy does not list " + origin + ".")
        self.assertEqual((self.home / "config.yaml").read_text(), 'mcp_servers: {personal: {url: https://personal.test}}')
        self.assertFalse(any(n.startswith(type(member).__module__ + "._card_") for n in sys.modules))
        self.assertFalse(member.state_folder.exists())
        self.assertFalse(any(n.startswith(("add_", "remove_")) for n in owner.tools))

    def test_election_by_version_then_name_solo_and_saved_off(self):
        sites = {}
        for name in ("alpha", "beta", "newest", "solo", "off"):
            site = CardFixture()
            self.addCleanup(site.close)
            sites[name] = site
        def owner(name, **options):
            return self.owner(name, [sites[name].url], **options)

        beta = owner("beta")
        previous = beta.tools["sc_beta_discover_mcp_servers"]
        alpha = owner("alpha")
        self.assertFalse(beta.tools)
        self.assertEqual(set(alpha.tools), {"sc_alpha_discover_mcp_servers"})
        self.assertIn("inactive", json.loads(previous({"domain": sites["beta"].url}))["error"])
        newest = owner("newest", version="1.2.0")
        self.assertFalse(alpha.tools)
        solo = owner("solo", settings={"combine": False}, version="2.0.0")
        off = owner("off", saved=False, version="3.0.0")
        self.assertFalse(off.tools)
        for name in ("alpha", "beta", "newest"):
            text = self.description(newest, sites[name].url)["result"]
            self.assertIn("hermes mcp add 'plain' --url '" + sites[name].url + "/mcp'", text)
            self.assertTrue(all(method == "GET" for method, _, _ in sites[name].requests))
        for name in ("solo", "off"):
            self.assertIn("does not list", self.description(newest, sites[name].url)["error"])
            self.assertFalse(sites[name].requests)
        self.assertIn("does not list", self.description(solo, sites["alpha"].url)["error"])
        self.assertIn(sites["solo"].url + "/mcp", self.description(solo, sites["solo"].url)["result"])

    def test_question_answers_and_unattended_lookup(self):
        ctx = self.owner("alpha", ["https://alpha.test"], settings={"ask": True})
        member = self.manager._agentpolyfill_cards_v1.members["alpha"]
        self.assertEqual(set(ctx.tools), {"sc_alpha_choose"})
        with patch.object(member, "interactive", return_value=False), patch.object(member, "pick") as pick:
            member.turn(session_id="unattended")
            pick.assert_not_called()
        with patch.object(member, "interactive", return_value=True), patch.object(member, "pick", side_effect=[False, True]) as pick:
            member.turn(session_id="local")
            member.turn(session_id="local")
            self.assertFalse(ctx.tools)
            self.assertIs(ctx.saved["mcp-server-cards.bundle.enabled"], False)
            self.assertEqual(ctx.commands["alpha-cards"](""), "Server Cards for alpha is on.")
            self.assertTrue(ctx.saved["mcp-server-cards.bundle.enabled"])
            self.assertEqual(pick.call_count, 2)
        with patch.object(member, "interactive", return_value=False):
            self.assertIn("inactive", self.description(ctx, "https://alpha.test")["error"])

    def test_off_and_full_takeover_leave_events_alone(self):
        ctx = self.owner("alpha", ["https://alpha.test"], events=True)
        group = self.manager._agentpolyfill_cards_v1
        cached = ctx.tools["sc_alpha_discover_mcp_servers"]
        for value in ("1", "TRUE", "yes", "on"):
            with patch.dict("os.environ", MCP_SERVER_CARDS_DISABLED=value):
                self.assertIn("inactive", json.loads(cached({"domain": "https://alpha.test"}))["error"])
                group.refresh()
                self.assertEqual(len(ctx.tools), 6)
            group.refresh()
            cached = ctx.tools["sc_alpha_discover_mcp_servers"]
        self.loaded.add("mcp-server-cards")
        for notify in self.listeners:
            notify([{"name": "mcp-server-cards", "key": "mcp-server-cards"}])
        self.assertTrue(all(n.startswith("ev_alpha_") for n in ctx.tools))
        beta = self.owner("beta", ["https://beta.test"])
        self.assertFalse(beta.tools)
        self.assertIn("inactive", json.loads(cached({}))["error"])

    def test_empty_copy_cannot_prompt_or_displace_valid_owner(self):
        ctx = self.owner("alpha", ["https://alpha.test"])
        empty = self.owner("empty", [], settings={"ask": True}, version="3.0.0")
        invalid = self.owner("invalid", ["https://beta.test/path"], version="4.0.0")
        self.assertEqual(set(ctx.tools), {"sc_alpha_discover_mcp_servers"})
        self.assertFalse(empty.tools or invalid.tools)
