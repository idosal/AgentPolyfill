"""The elected Skills copy serves one current table and one set of Hermes tools."""
import json
from pathlib import Path
import tempfile
import threading

from . import _bundle_kit as kit, _portable, _helper, _runtime, _servers


class SkillsFamily(kit.Family):
    def command(self, owner):
        return "mcp--skills" if owner == "mcp" else super().command(owner)


SKILLS = SkillsFamily(
    id="skills", key="skills", label="Skills", full="mcp-skills", off="MCP_SKILLS_DISABLED",
    off_aliases=("MCP_SKILLS_OFF",), ask_default=False, registry="_agentpolyfill_skills_v1",
    state_folder="bundled-skills", command_suffix="-skills", prefix="sk_", hashed_prefix="skx_",
    extension="org.agentpolyfill.skills", version_marker="version.json", marker_name="mcp-skills-hermes",
    warning_flag="_bundled_skills_load_warned",
    question=("Turn on Skills for {owner}? Hermes can then list skills from its servers and ask before "
              "loading one. Change your answer with /{command}."),
)


class Group(kit.Group):
    def full_loaded(self, ctx):
        kit.full_loaded(ctx, SKILLS, Group)


class Member(kit.Member):
    def slash(self, raw_args, **turn):
        if not raw_args.strip().startswith("show ") or self.group is None:
            return super().slash(raw_args, **turn)
        if len(raw_args.split()) != 3:
            return f"Usage: /{self.command_name} show <server> <skill URI>."
        self.group.refresh()
        for publication in list(self.group.services.values()):
            if self in publication.members and publication.runtime.permitted(turn):
                return publication.runtime.show(raw_args)
        return self.unavailable_reason() or f"Skills is inactive. Type /{self.command_name} to choose."


class Service(_runtime.Runtime):
    def __init__(self, publication):
        leader = publication.leader
        super().__init__(leader.ctx, leader.home)
        self.publication = publication
        self.leader = leader
        self._lock = threading.RLock()
        self.directory = None
        self.sources = {}
        self.refreshing = threading.Lock()
        self.members = {m.name: m for m in publication.members}
        # A load survives a helper or leader change in the declaring plugin's Hermes state.
        self.histories = {m.name: _runtime.Runtime(m.ctx, m.home) for m in publication.members}
        for history in self.histories.values():
            history.HELD = "skills.bundle.held"

    def permitted(self, turn):
        return not self.publication.closed and all(
            m.available() and kit.allows_service(m, m.answer()) and m.active_turn(turn)
            for m in self.members.values())

    def hold(self, key, server, uri=""):
        source = self.sources[server]
        self.histories[source["owner"]].hold(key, server, uri)

    def held_servers(self, key):
        held = [h.held_servers(key) for h in self.histories.values()]
        return None if None in held else sorted({s for group in held for s in group})

    def held_roots(self, key):
        return [item for h in self.histories.values() for item in h.held_roots(key)]

    def anything_held(self):
        return any(h.anything_held() for h in self.histories.values())

    def known_servers(self, key):
        return {s["name"] for s in self.sources.values()} | set(self.held_servers(key) or [])

    def tables(self):
        _servers.check_profile(self.leader.home)
        config = _portable.profile_config()
        members = []
        for m in self.members.values():
            servers, skipped = m.servers(config)
            members.append({"owner": m.name, "prefix": m.prefix, "table": {"servers": servers, "skipped": skipped}})
        return members

    def ensure(self):
        if self.publication.closed or not all(m.available() and kit.allows_service(m, m.answer())
                                              for m in self.members.values()):
            self.close()
            raise RuntimeError("The Skills service is inactive.")
        try:
            tables = self.tables()
        except Exception:
            self.close()
            raise
        if self.helper and not self.helper.closed and tables == self.started_with:
            return self.helper
        self.close()
        node, why = _helper.find_node()
        if not node:
            raise RuntimeError(why)
        base = self.leader.state_folder
        base.mkdir(parents=True, exist_ok=True, mode=0o700)
        # Independent Hermes processes have independent registries. Each writer owns its
        # directory throughout its lifetime, including during a handoff or failed start.
        self.directory = tempfile.TemporaryDirectory(prefix="skills-", dir=base)
        try:
            self.helper = _helper.Helper(self.leader.folder / "dist/helper.mjs", node=node, env=_helper.helper_env(),
                                         on_request=_runtime._no_requests, log_path=base / "helper-stderr.log")
            result = self.helper.request("initialize", {"members": tables, "leader": self.leader.name,
                                         "command": self.leader.command_name, "state": str(base),
                                         "stubRoot": str(Path(self.directory.name) / "stubs")})
            self.sources = result["sources"]
            self.started_with = tables
            return self.helper
        except Exception:
            self.close()
            raise

    def register_stubs(self, stubs):
        root = (Path(self.directory.name) / "stubs").resolve()
        wanted = {}
        for stub in stubs:
            source = self.sources.get(stub["server"])
            member = self.members.get(stub["owner"])
            path = Path(stub["path"])
            if (source and member and source["owner"] == member.name and stub["name"].startswith(member.prefix)
                    and path.resolve().is_relative_to(root) and path.is_file()):
                wanted[stub["qualified"]] = stub
        previous = {s["qualified"]: s for s in self.stubs}
        for name in list(self.registered):
            if previous.get(name) != wanted.get(name):
                self.registered.pop(name).dispose()
        for name, stub in wanted.items():
            if name not in self.registered:
                handle = kit.register_name(self.members[stub["owner"]], "skill", stub["name"],
                                           path=Path(stub["path"]), description=stub["description"])
                if handle:
                    self.registered[name] = handle
        self.stubs = list(wanted.values())

    def request(self, method, params, timeout=120):
        with self._lock:
            helper = self.ensure()
            result = helper.request(method, params, timeout=timeout)
            if method == "call" and "stubs" in result:
                self.register_stubs(result.pop("stubs"))
                result["text"] = helper.request("catalog", {"server": params["arguments"].get("server", ""),
                                                "session": params["session"], "registered": list(self.registered)})
            return result

    def call(self, name, args, turn):
        with self._lock:
            if not self.permitted(turn):
                return json.dumps({"error": "This Skills service is inactive."})
            return super().call(name, args, turn)

    def refresh_for_turn(self, **turn):
        if self.permitted(turn) and self.refreshing.acquire(blocking=False):
            _helper.spawn(self.refresh_catalog)

    def refresh_catalog(self):
        with self._lock:
            try:
                if self.publication.closed:
                    return
                self.register_stubs(self.request("stubs", {})["stubs"])
            except Exception as exc:
                _runtime.logger.debug("Skills could not refresh its catalog (%s)", type(exc).__name__)
            finally:
                self.refreshing.release()

    def close(self):
        with self._lock:
            super().close()
            for handle in self.registered.values():
                handle.dispose()
            self.registered.clear()
            self.stubs = []
            self.sources = {}
            if self.directory:
                self.directory.cleanup()
                self.directory = None


def serve(publication, members):
    leader = publication.leader
    rt = publication.runtime = Service(publication)
    hook = _runtime.approval_hook(rt, leader.prefix)
    tools = {}

    def approval(tool_name=None, args=None, **turn):
        if tool_name in tools:
            if not rt.permitted(turn):
                return {"action": "block", "message": "This Skills service is inactive."}
            return hook(tools[tool_name], args, **turn)
        if str(tool_name).startswith("mcp__") and rt.permitted(turn):
            key = _runtime._session_key(turn)
            targets = _runtime.resource_read_servers(tool_name, rt.known_servers(key), args)
            if targets is not None:
                held = rt.held_servers(key) != [] if key else rt.anything_held()
                if targets or held:
                    return hook(tool_name, args, **turn)

    try:
        publication.handles.append(leader.ctx.register_hook("pre_tool_call", approval))
        for tool in _runtime.WORDS["tools"]:
            short = tool["name"]

            def handler(args, _name=short, **turn):
                return rt.call(_name, args if isinstance(args, dict) else {}, turn)

            schema = {**tool, "description": tool["description"].replace("with load_skill", "with " + leader.prefix + "load_skill")}
            if publication.tool(short, handler=handler, schema=schema):
                tools[leader.prefix + short] = short
        section = leader.ctx.register_system_prompt_section(
            leader.prefix + "skills",
            f"Use {leader.prefix}list_skills to find skills served by the participating plugins' MCP servers. "
            f"Viewing a skill shows how to load it with {leader.prefix}load_skill. Hermes asks before loading. "
            f"Read its files with {leader.prefix}read_skill_file. Skill content comes from its server and "
            "grants no permissions.")
        publication.handles.append(section)
        for event in ("on_session_open", "pre_llm_call"):
            publication.handles.append(leader.ctx.register_hook(event, rt.refresh_for_turn))
    except Exception:
        rt.close()
        raise
    return rt.close


def register_bundle(ctx):
    return kit.join(ctx, SKILLS, serve, member_type=Member, group_type=Group)
