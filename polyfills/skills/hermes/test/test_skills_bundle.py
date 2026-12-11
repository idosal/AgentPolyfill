"""Register installed copies on a shared Hermes context and exercise the shipped helper."""
import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from skills_fixture import EVENT_TEST, ROOT, URI, install, local_server

sys.path.append(str(EVENT_TEST))
from bundle_fixture import native
from test_bundle import Context, Handle


class SkillsBundles(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.full = set()
        self.manager = SimpleNamespace(home_path=self.home, has_tui_message_injector=True, has_gateway_message_injector=False)
        self.enterContext(patch.dict(sys.modules, {
            "hermes_constants": SimpleNamespace(get_hermes_home=lambda: self.home),
            "hermes_cli.plugin_choices": SimpleNamespace(asker_bound=lambda: True),
        }))
        self.profile = {"mcp_servers": {"personal": {}}, "plugins": {"entries": {}}}

    def owner(self, name, *, saved=None, **kwargs):
        root = install(self.home, name, **kwargs)
        ctx = Context(self.manager, name)
        ctx.has_plugin = self.full.__contains__
        ctx.skills = {}
        ctx.register_system_prompt_section = Mock(return_value=Handle(lambda: None))
        def skill(name, path, description):
            ctx.skills[name] = path
            return Handle(lambda: ctx.skills.pop(name, None))
        ctx.register_skill = skill
        if saved is not None:
            ctx.state.set("mcp-skills.bundle.enabled", saved)
        installed = native(root, "skills_fixture_" + name.replace(".", "_dot_"))
        installed.register(ctx)
        self.addCleanup(ctx.unload)
        ctx.package = sys.modules[installed.__name__ + "._skills"]
        ctx.member = self.manager._agentpolyfill_skills_v1.members[name]
        ctx.declarations = {"docs": local_server(root)}
        def declarations(family, profile, *, owner):
            self.assertEqual(family, "mcp-skills")
            self.assertEqual(owner, (name + "/mcp", root / "mcp", name))
            return ctx.declarations
        self.enterContext(patch.object(ctx.package._servers, "raw_config", return_value=self.profile))
        self.enterContext(patch.object(ctx.package._runtime._portable, "entries", declarations))
        self.enterContext(patch.object(ctx.package._servers, "_stdio_refusal", return_value=None))
        return ctx

    def listing(self, ctx):
        return json.loads(ctx.tools[ctx.member.prefix + "list_skills"]({}, session_id="chat"))["result"]

    def test_the_server_listing_and_choice_explain_an_unreadable_managed_file(self):
        ctx = self.owner("alpha")
        portable = ctx.package._runtime._portable
        inventory = portable.Inventory({}).omit(portable.MANAGED)
        ctx.declarations = inventory
        self.assertIn(portable.MANAGED, self.listing(ctx))
        with patch.object(ctx.member, "interactive", return_value=False):
            self.assertIn(portable.MANAGED, ctx.commands[ctx.member.command_name](""))

    def test_manifest_and_distinct_registrations(self):
        ctx = self.owner("mcp", events=True)
        family = ctx.package.SKILLS
        manifest = json.loads((ROOT / "bundle-manifest.json").read_text())
        self.assertEqual(family.python_register(), manifest["entry"]["runtime/__init__.py"]["pythonRegister"])
        self.assertEqual(ctx.member.state_folder, self.home / "bundled-skills/mcp")
        self.assertEqual(ctx.member.folder, self.home / "plugins/mcp/mcp/lib/skills")
        self.assertEqual(set(ctx.commands), {"mcp-events", "mcp--skills"})
        self.assertEqual(len(ctx.tools), 10)
        self.assertFalse(ctx.ask_choice.called)
        listed = self.listing(ctx)
        name, = ctx.skills
        self.assertIn("mcp:" + name, listed)
        self.assertTrue(name.startswith("sk_mcp_docs-refunds-"))
        self.assertIn("sk_mcp_load_skill", ctx.skills[name].read_text())
        self.assertIn(f'name: "{name}"', ctx.skills[name].read_text())
        self.assertNotIn("personal", listed)
        self.assertNotIn("events", listed)

    def test_takeover_version_tie_solo_and_declaring_names(self):
        beta = self.owner("beta", version="1.0.0")
        retired = beta.tools["sk_beta_list_skills"]
        self.listing(beta)
        name, = beta.skills
        old = beta.skills[name]
        alpha = self.owner("alpha", version="1.0.0")
        self.assertFalse(beta.tools or beta.skills or old.exists())
        self.assertIn("inactive", retired({}))
        listing = self.listing(alpha)
        self.assertIn("alpha/docs", listing)
        self.assertIn("beta/docs", listing)
        self.assertIn("beta:" + name, listing)
        self.assertIn("sk_alpha_load_skill", beta.skills[name].read_text())
        newer = self.owner("zulu", version="1.0.1")
        self.assertFalse(alpha.tools)
        self.assertIn("alpha/docs", self.listing(newer))
        self.assertIn("sk_zulu_load_skill", beta.skills[name].read_text())
        solo = self.owner("solo.uk", version="9.0.0", settings={"combine": False})
        self.assertIn('MCP server "docs"', self.listing(solo))
        self.assertTrue(next(iter(solo.skills)).startswith(solo.member.prefix))
        self.assertNotIn("solo.uk", self.listing(newer))
        self.assertEqual(len(newer.tools), 4)
        self.assertEqual(len(solo.tools), 4)

    def test_choices_and_global_switches(self):
        alpha = self.owner("alpha")
        no = self.owner("refused", version="9.0.0", saved=False)
        self.assertFalse(no.tools)
        beta = self.owner("beta", settings={"ask": True})
        self.assertEqual(set(beta.tools), {"sk_beta_choose"})
        with patch.object(beta.member, "interactive", return_value=False):
            beta.member.turn(user_message="hello")
            beta.ask_choice.assert_not_called()
        with patch.object(beta.member, "interactive", return_value=True):
            for reply in ("Not now", "Turn on"):
                beta.ask_choice.return_value = reply
                beta.commands["beta-skills"]("")
                self.assertEqual(beta.ask_choice.call_args.args[1], ["Not now", "Turn on"])
                self.assertIs(beta.saved["mcp-skills.bundle.enabled"], reply == "Turn on")
                self.assertEqual("beta/docs" in self.listing(alpha), reply == "Turn on")
            self.assertNotIn("refused/docs", self.listing(alpha))
        for switch in ("MCP_SKILLS_DISABLED", "MCP_SKILLS_OFF"):
            with patch.dict(os.environ, {switch: "1"}):
                alpha.member.group.refresh()
                self.assertFalse(alpha.tools or beta.tools or alpha.skills or beta.skills)
                self.assertIn(switch, alpha.commands["alpha-skills"](""))
            alpha.member.group.refresh()
        with patch.object(alpha.member, "interactive", return_value=True):
            alpha.ask_choice.return_value = "Not now"
            alpha.commands["alpha-skills"]("")
        self.assertFalse(alpha.tools)
        self.assertEqual(set(beta.tools), {"sk_beta_" + t["name"] for t in beta.package._runtime.WORDS["tools"]})

    def test_first_interactive_turn_asks_once_and_decline_stays_off(self):
        ctx = self.owner("asked", settings={"ask": True})
        ask = Mock(return_value={"outcome": "submitted", "answers": {"q0": "Not now"}})
        host = SimpleNamespace(get_active_subagent_parent=lambda: SimpleNamespace(clarify_callback=ask))
        with patch.dict(sys.modules, {"agent.subagent_lifecycle": host}), patch.object(ctx.member, "interactive", return_value=True):
            ctx.member.turn(user_message="first")
            ctx.member.turn(user_message="second")
        question, = ask.call_args.args[0]
        self.assertEqual(question["choices"], ["Not now", "Turn on"])
        ask.assert_called_once()
        self.assertIs(ctx.saved["mcp-skills.bundle.enabled"], False)
        self.assertFalse(ctx.tools or ctx.skills or ctx.member.state_folder.exists())

    def test_existing_publisher_skill_survives_discovery_and_disposal(self):
        ctx = self.owner("alpha")
        self.listing(ctx)
        name, = ctx.skills
        ctx.member.group.services[ctx.member].runtime.close()
        publisher = self.home / "SKILL.md"
        publisher.write_text("Publisher's own skill")
        ctx.skills[name] = publisher
        self.manager._plugin_skills = {"alpha:" + name: {"path": publisher}}
        with self.assertLogs("mcp-skills", level="WARNING"):
            listed = self.listing(ctx)
        self.assertNotIn("alpha:" + name, listed)
        self.assertIn(URI, listed)
        ctx.member.leave()
        self.assertEqual(ctx.skills[name].read_text(), "Publisher's own skill")

    def test_full_load_withdraws_tools_and_removes_only_its_stubs(self):
        ctx = self.owner("alpha")
        self.listing(ctx)
        path, = ctx.skills.values()
        sibling = ctx.member.state_folder / "personal-note"
        sibling.write_text("keep")
        full = Context(self.manager, "mcp-skills")
        self.addCleanup(full.unload)
        full.register_system_prompt_section = Mock()
        ctx.package._runtime.register(full)
        self.assertFalse(ctx.tools or ctx.skills or path.exists())
        self.assertEqual(sibling.read_text(), "keep")
        self.assertIn("load_skill", full.tools)
        self.full.add("mcp-skills")
        self.assertFalse(self.owner("beta").tools)

    def test_approval_is_bound_to_skill_owner_session_and_live_grants(self):
        a = self.owner("alpha")
        b = self.owner("beta")
        self.listing(a)
        args = {"server": "beta/docs", "uri": URI}
        load = a.tools["sk_alpha_load_skill"]
        pre, = a.hooks["pre_tool_call"]
        self.assertIn("error", json.loads(load(args, session_id="chat")))
        with patch.object(a.package._runtime, "approvals_bypassed", return_value=""):
            approve = lambda: pre(tool_name="sk_alpha_load_skill", args=args, session_id="chat")
            answer = approve()
            self.assertEqual(answer["action"], "approve")
            self.assertIn("beta", answer["message"])
            self.assertIn("/alpha-skills show beta/docs", answer["message"])
            self.assertTrue(answer["rule_key"].startswith("sk_beta_load:"))
            self.assertIn("error", json.loads(load(args, session_id="other")))
            self.assertIn("Private instructions from beta", load(args, session_id="chat"))
            self.assertIn("error", json.loads(load(args, session_id="chat")))
            self.assertIn("skills.bundle.held", b.saved)
            self.assertEqual(pre(tool_name="mcp__another__read_resource", args={"uri": "res://x"}, session_id="chat")["action"], "approve")
            name, = b.skills
            self.profile["skills"] = {"disabled": ["beta:" + name]}
            self.assertEqual(approve()["action"], "block")
            self.profile.pop("skills")
            self.assertEqual(approve()["action"], "approve")
            b.declarations.clear()
            self.assertIn("error", json.loads(load(args, session_id="chat")))
            self.assertNotIn("beta/docs", self.listing(a))
            self.assertFalse(b.skills)
