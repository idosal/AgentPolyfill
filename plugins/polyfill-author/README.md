# polyfill-author

Three skills for agents:

- `add-polyfill` adds a polyfill to a plugin whose MCP server uses an
  extension, with the [setup command](../../examples/plugin-with-polyfill/),
  so the people who install the plugin get the extension in hosts that have
  not shipped it.
- `create-polyfill` builds client support for a published MCP extension inside
  a host that has not shipped it, to the
  [polyfill contract](../../docs/polyfill-contract.md).
- `design-extension` designs new behaviour on top of MCP the way the
  protocol's extension rules expect, starting by checking whether an existing
  slot or proposal already covers it.

```
/plugin install polyfill-author --marketplace idosal/AgentPolyfill
```
