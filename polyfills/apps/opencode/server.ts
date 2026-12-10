// OpenCode lists a plugin for its terminal only when the plugin has a server
// entry. The form needs nothing on the server: OpenCode itself serves the
// app's reads and tool calls when MCP Apps are on.
import { Plugin } from '@opencode/plugin';

export default Plugin.define({id: 'mcp-apps', setup() {}});
