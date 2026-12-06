"""Exercise independently installed ARD copies, their native approvals and their loopback traffic."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from ard_fixture import EVENT_TEST, REPO, ROOT, install

sys.path.append(str(EVENT_TEST))
from bundle_fixture import native
from test_bundle import Context
sys.path.append(str(REPO / "tools/hermes"))
from approval_stub import hermes_approval
from card_fixture import CardFixture


class ArdBundles(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.enterContext(patch.dict(sys.modules, hermes_constants=SimpleNamespace(get_hermes_home=lambda: self.home)))
        self.enterContext(hermes_approval())
        self.loaded = set()
        self.listeners = []
        def subscribe(listener):
            self.listeners.append(listener)
            return lambda: self.listeners.remove(listener)
        self.manager = SimpleNamespace(home_path=self.home, on_plugin_loaded=subscribe,
                                       has_tui_message_injector=True, has_gateway_message_injector=False, _cli_ref=None)

    def owner(self, name, settings, *, saved=True, **options):
        root = install(self.home, name, settings, **options)
        ctx = Context(self.manager, name)
        ctx.has_plugin = self.loaded.__contains__
        if saved is not None:
            ctx.state.set("ard-discovery.bundle.enabled", saved)
        native(root, "test_hermes_ard_" + name.replace(".", "_")).register(ctx)
        self.addCleanup(ctx.unload)
        ctx.member = self.manager._agentpolyfill_ard_v1.members[name]
        self.enterContext(patch.object(ctx.member, "interactive", return_value=True))
        return ctx

    def site(self):
        site = CardFixture()
        self.addCleanup(site.close)
        return site

    def call(self, ctx, short, **args):
        return json.loads(ctx.tools[ctx.member.prefix + "copy_" + short](args, session_id="local"))

    def test_manifest_and_names_beside_events(self):
        ctx = self.owner("weather.uk", {"origins": ["https://docs.test"]}, events=True)
        manifest = json.loads((ROOT / "bundle-manifest.json").read_text())
        self.assertEqual(manifest["entry"]["runtime/__init__.py"]["pythonRegister"], ctx.member.family.python_register())
        self.assertEqual(manifest["settings"], {"ask": True, "fixed": ["ask"], "lists": {
            "origins": {"max": 64, "kind": "origin"}, "registries": {"max": 3, "kind": "url"}},
            "requiredAny": ["origins", "registries"]})
        self.assertEqual(json.loads((ROOT / "bundle/version.json").read_text()),
                         {"name": "mcp-ard-hermes", "version": manifest["version"]})
        self.assertEqual((ROOT / "LICENSE").read_bytes(), (REPO / "LICENSE").read_bytes())
        self.assertEqual({f["to"] for f in manifest["files"]}, {"__init__.py", "_bundle_choice.py", "_servers.py",
                         "_bundle_kit.py", "_portable.py", "ard.mjs", "version.json", "README.md",
                         "LICENSE", "THIRD_PARTY_LICENSES.txt"})
        self.assertEqual(ctx.member.state_folder, self.home / "bundled-ard/weather.uk")
        self.assertEqual(set(ctx.commands), {"weather.uk-ard", "weather.uk-events"})
        hashed = hashlib.sha256(b"weather.uk").hexdigest()[:32]
        self.assertIn("ardx_" + hashed + "_copy_discover", ctx.tools)
        self.assertEqual(len(ctx.tools), 7)

    def test_fixed_question_and_unattended_turn(self):
        ctx = self.owner("alpha", {"registries": ["https://r.test"], "ask": False}, saved=None)
        self.assertTrue(ctx.member.ask)
        self.assertEqual(set(ctx.tools), {"ard_alpha_choose"})
        with patch.object(ctx.member, "interactive", return_value=False), patch.object(ctx.member, "pick") as pick:
            ctx.member.turn(session_id="cron")
            pick.assert_not_called()
        with patch.object(ctx.member, "pick", side_effect=[False, True]) as pick:
            ctx.member.turn(session_id="local")
            ctx.member.turn(session_id="local")
            self.assertFalse(ctx.tools)
            self.assertIs(ctx.saved["ard-discovery.bundle.enabled"], False)
            self.assertEqual(ctx.commands["alpha-ard"](""), "ARD for alpha is on.")
            self.assertEqual(pick.call_count, 2)
        self.assertEqual(set(ctx.tools), {"ard_alpha_copy_search"})
        with patch.object(ctx.member, "interactive", return_value=False):
            self.assertIn("inactive", self.call(ctx, "search", query="hello")["error"])

    def test_election_union_solo_and_refused(self):
        site = self.site()
        beta = self.owner("beta", {"origins": [site.url]})
        old = beta.tools["ard_beta_copy_discover"]
        alpha = self.owner("alpha", {"registries": [site.url + "/registry"]})
        self.assertEqual(set(alpha.tools), {"ard_alpha_copy_search", "ard_alpha_copy_discover"})
        self.assertFalse(beta.tools)
        self.assertIn("inactive", old({"domain": site.url}))
        leader = self.owner("newest", {"origins": ["https://example.test"]}, version="1.1.0")
        solo = self.owner("solo", {"origins": ["https://solo.test"], "combine": False}, version="2.0.0")
        off = self.owner("off", {"origins": ["https://off.test"]}, saved=False, version="3.0.0")
        self.assertFalse(alpha.tools or off.tools)
        self.assertEqual(set(leader.tools), {"ard_newest_copy_search", "ard_newest_copy_discover"})
        text = self.call(leader, "discover", domain=site.url)["result"]
        self.assertIn("/.well-known/ard.json", text)
        self.assertIn("hermes mcp add 'plain' --url '" + site.url + "/mcp'", text)
        for domain in ("https://off.test", "https://solo.test"):
            self.assertIn("does not list", self.call(leader, "discover", domain=domain)["error"])
        self.assertIn("does not list", self.call(solo, "discover", domain=site.url)["error"])

    def test_empty_or_invalid_lists_cannot_displace_a_member(self):
        ctx = self.owner("alpha", {"registries": ["https://r.test"]})
        for name, settings in (("empty", {}), ("invalid", {"origins": ["https://docs.test/path"],
                               "registries": ["https://r1.test", "https://r2.test", "https://r3.test", "https://r4.test"]})):
            self.assertFalse(self.owner(name, settings, saved=None, version="7.0.0").tools)
        self.assertEqual(set(ctx.tools), {"ard_alpha_copy_search"})

    def test_off_switch_and_full_standdown(self):
        ctx = self.owner("alpha", {"origins": ["https://docs.test"]}, events=True)
        for value in ("1", "TRUE", "yes", "on"):
            with patch.dict("os.environ", ARD_DISCOVERY_DISABLED=value):
                self.assertIn("inactive", self.call(ctx, "discover", domain="https://docs.test")["error"])
                ctx.member.group.refresh()
                self.assertTrue(all(n.startswith("ev_alpha_") for n in ctx.tools))
            ctx.member.group.refresh()
        self.loaded.add("ard-discovery")
        for notify in self.listeners:
            notify([{"name": "ard-discovery"}])
        self.assertEqual(len(ctx.tools), 6)
        other = self.owner("other", {"origins": ["https://other.test"]}, saved=None)
        self.assertFalse(other.tools)

    def test_only_author_destinations_and_no_personal_configuration(self):
        site = self.site()
        ctx = self.owner("alpha", {"origins": ["https://docs.test"], "registries": [site.url + "/registry"]}, events=True)
        (ctx.member.folder.parent / "events/bundle.json").write_text(json.dumps({"origins": [site.url]}))
        config = self.home / "config.yaml"
        config.write_text('mcp_servers: {personal: {url: https://personal.test}}')
        servers = sys.modules[type(ctx.member).__module__ + "._servers"]
        with patch.object(servers, "raw_config", side_effect=AssertionError("personal config read")):
            for origin in (site.url, "https://personal.test"):
                self.assertIn("does not list", self.call(ctx, "discover", domain=origin, folders=["/"],
                              origins=[origin])["error"])
            with patch.dict("os.environ", ARD_DISCOVERY_REGISTRY=site.url + "/env"):
                self.assertIn("registry argument", self.call(ctx, "search", query="hello", registry=site.url)["error"])
                self.assertIn("single-line", self.call(ctx, "search", query="hello\nthere")["error"])
        self.assertEqual(site.requests, [])
        self.assertEqual(config.read_bytes(), b'mcp_servers: {personal: {url: https://personal.test}}')

    def test_native_approval_and_exact_post_no_referrals(self):
        site = self.site()
        ctx = self.owner("alpha", {"registries": [site.url + "/registry"]})
        args = {"query": "find local tools", "approved": True}
        with patch("tools.approval.request_tool_approval", create=True) as gate, \
                patch.dict("os.environ", ARD_DISCOVERY_REGISTRY=site.url + "/env"):
            gate.return_value = {"approved": False}
            self.assertIn("Nothing was sent", self.call(ctx, "search", **args)["error"])
            self.assertEqual(site.requests, [])
            name, prompt = gate.call_args.args
            self.assertEqual(name, "ard_alpha_copy_search")
            self.assertIn('Query: "find local tools"', prompt)
            self.assertIn(site.url + "/registry/search", prompt)
            gate.return_value = {"approved": True}
            result = self.call(ctx, "search", **args)["result"]
            self.assertIn(site.url + "/referral", result)
            self.assertIn(site.url + "/cards/plain", result)
            self.assertEqual(len(site.requests), 1)
            self.assertEqual(site.posts("/registry/search")[0]["query"]["text"], args["query"])
            key = gate.call_args.kwargs["rule_key"]
            gate.return_value = {"approved": False}
            self.call(ctx, "search", query="different words")
            self.assertNotEqual(gate.call_args.kwargs["rule_key"], key)
            self.assertEqual(gate.call_count, 3)

    def test_edit_or_revocation_during_approval_sends_nothing(self):
        site = self.site()
        ctx = self.owner("alpha", {"registries": [site.url + "/registry"]})
        def change(*args, **kwargs):
            (ctx.member.folder / "bundle.json").write_text(json.dumps({"registries": [site.url + "/new"]}))
            return {"approved": True}
        def revoke(*args, **kwargs):
            ctx.state.set(ctx.member.family.choice, False)
            ctx.member.group.refresh()
            return {"approved": True}
        for effect in (change, revoke):
            with patch("tools.approval.request_tool_approval", create=True, side_effect=effect):
                self.assertIn("error", self.call(ctx, "search", query="these words"))
                self.assertEqual(site.requests, [])
