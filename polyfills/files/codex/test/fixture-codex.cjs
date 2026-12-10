// Effective configuration and installed rows for the disposable Codex home.
const fs = require('node:fs');
const path = require('node:path');
const file = name => path.join(process.env.CODEX_HOME, name);
const read = name => JSON.parse(fs.readFileSync(file(name)));
const has = name => fs.existsSync(file(name));
const args = process.argv.slice(2);
const [group, op, key] = args;
const market = args.includes('--marketplace') ? args[args.indexOf('--marketplace') + 1] : undefined;
const show = value => process.stdout.write(JSON.stringify(value));

async function main() {
    fs.appendFileSync(file('commands.log'), args.join(' ') + '\n');
    if (group === 'features' && op === 'list') return console.log('mcp_tool_list_changed under development true');
    if (!args.includes('--json')) process.exit(1);
    const broken = has('broken.json') ? read('broken.json') : [];
    if (group === 'plugin' && op === 'marketplace' && key === 'list') {
        return show({ marketplaces: [{ name: 'local' }, ...broken.filter(n => n !== 'local').map(name => ({ name }))] });
    }
    if (has('hang-whole') && op === 'list' && !market) return setTimeout(() => {}, 30000);
    if (group === 'plugin' && op === 'list') {
        if (broken.includes(market) || (!market && broken.length)) process.exit(1);
        if (market && has('garbled')) return process.stdout.write('not json');
        if (market === 'openai-curated-remote') {
            while (has('hold-account')) await new Promise(resolve => setTimeout(resolve, 20));
        }
        const { installed } = read('installed.json');
        return show({ installed: market ? installed.filter(p => p.marketplaceName === market) : installed });
    }
    const rows = Object.values(read('effective.json'));
    if (group === 'mcp' && op === 'list') return show(rows.map(r => ({ name: r.name, enabled: r.enabled,
        disabled_reason: r.disabled_reason, transport: r.transport, auth_status: r.auth_status ?? 'unknown' })));
    const row = rows.find(r => r.name === key);
    if (group === 'mcp' && op === 'get' && row) {
        const { auth_status, ...effective } = row;
        return show(effective);
    }
    process.exit(1);
}
main().catch(() => process.exit(1));
