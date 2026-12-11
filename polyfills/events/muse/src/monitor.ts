import { launch } from '../../../../tools/muse-grok/runtime.ts';
import { museStateDir } from './muse.ts';
import { monitorTools } from './monitor-tools.ts';

const monitor = monitorTools(process.env, museStateDir());
launch('mcp-event-monitor', monitor.instructions, monitor.tools);
process.stdin.once('end', monitor.close);
