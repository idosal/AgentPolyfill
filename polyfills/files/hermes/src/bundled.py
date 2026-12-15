"""The elected owner's Files command and its current server grants."""
from copy import deepcopy

from . import _portable, _runtime, _servers
from ._family import FILES, kit


def leave_to_hermes(name, cfg):
    if any(key in cfg for key in _runtime.FILTERS):
        return "Hermes limits this server's tools"
    return _runtime.cost_policy(name, cfg)


class Member(kit.Member):
    def snapshot(self, profile):
        servers, skipped = self.servers(profile)
        settings = _runtime.file_settings(self.ctx)
        # Downloads stay with the server's owner, including when another plugin leads.
        settings.pop("MCP_FILES_DIR", None)
        table = {"owner": self.name, "command": self.command_name, "base": str(self.state_folder),
                 "table": {"servers": servers, "skipped": skipped}, "settings": settings}
        # Raw fields dropped from the Node table still contribute to the approved declaration.
        raw = _portable.entries(FILES.full, profile, owner=(self.key, self.root / "mcp", self.name))
        entry = profile.get("plugins", {}).get("entries", {}).get(self.ctx.plugin_id)
        return table, (raw, entry, self.ctx.get_config("servers", None), self.ctx.get_config("skip", None))

    def controls(self, show, answer):
        # The kit offers its first-turn picker directly.
        self.offer_tool = show and answer is None and not self.picker_marker.exists()

    def slash(self, raw_args, **turn):
        if raw_args.strip() in ("", "status", "preference"):
            return super().slash(raw_args, **turn)
        if self.group is None:
            return self.unavailable_reason()
        with self.group.lock:
            self.group.refresh()
            reason = self.unavailable_reason()
            if reason:
                return reason
            for publication in self.group.services.values():
                if self not in publication.members:
                    continue
                if self is not publication.leader:
                    return f"Use /{publication.leader.command_name} for this group's Files commands."
                if not all(member.active_turn(turn) for member in publication.members):
                    return self.session_instruction()
                command = publication.files_command
                break
            else:
                return f"To turn on Files for {self.name}, type /{self.command_name}."
        return command(raw_args)


def serve(publication, members):
    leader = publication.leader

    def configuration():
        _servers.check_profile(leader.home)
        if publication.closed or not all(m.available() and kit.allows_service(m, m.answer()) for m in members):
            raise ValueError("The Files group or its permissions changed.")
        profile = _portable.profile_config()
        tables, grants = zip(*(member.snapshot(profile) for member in members))
        config = {"members": tables, "leader": leader.name, "command": leader.command_name}
        revision = {**config, "members": tuple(_runtime.approval_settings(table) for table in tables)}
        return config, deepcopy((revision, grants, profile.get("plugins", {}).get("entries", {}).get(FILES.full)))

    publication.files_command, close = _runtime.command_runtime(leader.ctx, configuration, leader.command_name,
                                                                share_saved_files=True)

    def handler(tool):
        def run(args, **turn):
            if publication.closed or not all(member.active_turn(turn) for member in members):
                return "Files is unavailable in this session."
            return _runtime.model_call(publication.files_command, tool, args)
        return run

    for schema in _runtime.MODEL_TOOLS:
        publication.tool(schema["name"], handler=handler(schema["name"]), schema=schema)
    return close


def register_bundle(ctx):
    return kit.join(ctx, FILES, serve, member_type=Member, standdown=leave_to_hermes)
