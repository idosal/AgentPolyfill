# Bundling a family on Hermes

Ship `_bundle_kit.py`, `_bundle_choice.py`, `_servers.py` and the Hermes adapters' `_portable.py` beside your package's `__init__.py`. Copy them in your build, compare them in its `--check` mode, and list each file in your bundle manifest. In the installed plugin, the default package folder is `mcp/lib/<family id>`.

## Describe the family

Define a frozen `Family` in your package. For example, a Files copy could use these names and question. Set `ask_default` to the value of `settings.ask` in your bundle manifest.

```python
from . import _bundle_kit as kit

FILES = kit.Family(
    id="files", key="files", label="Files", full="mcp-files", off="MCP_FILES_OFF",
    ask_default=True, registry="_agentpolyfill_files_v1", state_folder="bundled-files",
    command_suffix="-files", prefix="fi_", hashed_prefix="fix_",
    extension="org.agentpolyfill.files", version_marker="version.json",
    marker_name="mcp-files-hermes", warning_flag="_bundled_files_load_warned",
    question="Turn on Files for {owner}? Change your answer with /{command}.",
)
```

Use the family's established plugin name and environment switch. Put additional spellings in `off_aliases`, a tuple. For Skills, use `off="MCP_SKILLS_DISABLED"` and `off_aliases=("MCP_SKILLS_OFF",)`. An environment value of `1` turns the family off. Use distinct prefixes for simple and hashed tool and skill names. A dotted owner or an owner longer than 40 characters uses the hashed prefix and 32 hex digits. Account for the prefix, owner and trailing underscore when choosing short names that fit Hermes's tool-name limit.

The version marker is a package-relative JSON file containing a semantic version in `version`. When you specify `marker_name`, it must also contain that exact `name`. The question can interpolate `{label}`, `{owner}` and `{command}`. Describe what turning the family on allows. Leave `grant_instruction` unset for a family that never starts a turn. A family that starts turns supplies the instruction for granting gateway injection, with `{key}` for the shell-quoted config key and `{config}` for the profile's config file. The kit checks the operator's grant and the availability of a session wake route for that family.

In your manifest's `mcp/plugin.json` operation, set `extensions[family.extension].folder` to the installed package folder. Set the `pythonRegister` lines for `runtime/__init__.py` to `family.python_register()`. This generates the family-specific function, import name and warning flag so Hermes can report a missing package. Each loader calls its package's `register_bundle(ctx)` from the owning plugin's single `register(ctx)`. The native entry must be `<owner>/runtime` beside the portable entry `<owner>/mcp`.

## Serve the elected members

```python
def register_bundle(ctx):
    return kit.join(ctx, FILES, serve, standdown=leave_to_hermes)

def serve(publication, members):
    def list_servers(args, **turn):
        import json
        return json.dumps({m.name: sorted(m.servers()[0]) for m in members})

    publication.tool("servers", handler=list_servers, schema={
        "description": "List the publisher's file servers.",
        "parameters": {"type": "object", "properties": {}},
    })
```

Here `leave_to_hermes(name, config)` returns a reason to exclude a server or `None` to keep it. Omit `standdown` if the family has no additional exclusions. During registration of the enabled full plugin, call `kit.full_loaded(ctx, FILES)` to withdraw existing tools immediately. The kit also checks `ctx.has_plugin(FILES.full)`.

Each member supplies `name`, `root` (the publisher's collection), `folder` (its copy), `ctx`, and `state_folder` under the Hermes profile. `member.servers()` returns `(allowed, skipped)` for the owner's registered declarations in `mcp/mcp.json`, with the owner and full plugin's server limits applied. The inventory excludes personal servers and reads no declarations from `mcp/lib/`. Re-read it for operations that depend on current grants. Keep owner identity when combining tables.

The copy with the newest version serves all eligible members that allow combining. Equal versions use ascending plugin-name order. A member with `"combine": false` serves alone. The kit calls the elected copy's `serve(publication, members)` once for that set and disposes it when its membership or leader changes. Use `publication.tool(short, schema=..., handler=...)` and `publication.skill(short, path=..., description=...)` for native names. Both add the leader's prefix, return whether registration succeeded, and release successful registrations on disposal. A visible duplicate logs a warning and leaves the first registration in place. `serve` may return a zero-argument cleanup function for family-owned resources. Keep helpers, session routing, tool bodies, current per-operation approvals and skill content with the family.

## Consent and availability

The person's command is `/<owner><command_suffix>`. It opens the local Hermes question with “Not now” first and “Turn on” second. The answer lives in the owning plugin's state under `<full>.bundle.enabled`. A saved off excludes the owner even when the author sets `"ask": false`. The same command changes either answer.

A copy that asks offers its question once in an eligible local session. Dismissal leaves the slash command available. An unattended session cannot answer the question. The kit guards tool calls for copies that ask and withdraws registrations when the full plugin loads or the family is off. A missing setting uses the family default for `ask` and true for `combine`. An invalid settings file requires a question and disables combining. In plugin-host isolation only the per-owner command registers.

When a lookup fails, `member.servers()` leaves the affected servers out and adds the reason to `skipped` under a label in parentheses, such as `(package servers)`, which no Hermes server name can take. Include these entries in the family's listing answer. A configuration the kit cannot read at all raises `_portable.ConfigError`, whose text is the reason. The kit writes each reason once on stderr and appends it to the answer of the person's command. When it cannot confirm the copy from `mcp/plugin.json` or read its version marker, it registers only that command and a session notice, both giving the reason, and no tools. A copy that stands down because the full plugin is enabled, the family is off or the person chose off says nothing.
