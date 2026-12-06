import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { CALL, handlers, redeem, SERVER } from "../src/approval.ts";
import { answerHook, eagerName, revokeConversation, TICKET_ARG, TICKET_TTL_MS } from "../../../server-cards/antigravity/src/gate.ts";

const conversationId = "10000000-0000-4000-8000-000000000001";
const args = { server: "shop", tool: "orders", arguments: { month: 1 } };
const table = { servers: { shop: { command: "shop" } }, skipped: {} };

export async function observe(scratch) {
  assert.equal(TICKET_TTL_MS, 60 * 60_000);
  const traces = [];
  async function scenario(run) {
    const base = path.join(scratch, String(traces.length));
    mkdirSync(base);
    const tickets = path.join(base, "tickets");
    const files = () => existsSync(tickets) ? readdirSync(tickets) : [];
    const settings = { downloads: path.join(base, "downloads") };
    const gate = handlers(() => ({ off: false, table, settings }));
    const issued = Date.now();
    let now = issued;
    let calls = 0;
    let nonce;
    function state() {
      const count = files().length;
      assert.ok(count <= 1);
      return { onDisk: count === 1, calls };
    }
    const trace = [{ state: state() }];
    await run({
      async issue() {
        const card = await answerHook({ conversationId, toolCall: { name: eagerName(SERVER, CALL), args } }, gate, base, issued, SERVER);
        assert.equal(card.decision, "force_ask");
        nonce = card.overwrite[TICKET_ARG];
        assert.match(nonce, /^[0-9a-f]{32}$/);
        const [file] = files();
        const ticket = JSON.parse(readFileSync(path.join(tickets, file)));
        assert.equal(ticket.issued, issued);
        trace.push({ action: "Issue", params: [1], state: state() });
        return nonce;
      },
      attempt({ input = args, servers = table, save = settings, ticket = nonce } = {}) {
        const clock = Date.now;
        try {
          Date.now = () => now;
          const carried = ticket ? { ...input, [TICKET_ARG]: ticket } : input;
          if (redeem(base, carried, servers, save).ok) calls++;
        } finally {
          Date.now = clock;
        }
        const k = isDeepStrictEqual([input, servers, save], [args, table, settings]) ? 1 : 2;
        trace.push({ action: "Attempt", params: [k, Boolean(ticket && ticket === nonce)], state: state() });
      },
      deadline(late) {
        now = issued + TICKET_TTL_MS + Number(late);
        if (late) trace.push({ action: "Expire", state: state() });
      },
      decline() {
        // The simulated host withholds the arguments. Only its turn cleanup removes the ticket.
        trace.push({ action: "Decline", state: state() });
        assert.equal(revokeConversation(base, conversationId), 1);
        trace.push({ action: "Revoke", state: state() });
      },
    });
    traces.push(trace);
  }
  await scenario(async s => {
    s.attempt();
    const nonce = await s.issue();
    s.attempt({ ticket: null });
    s.attempt({ ticket: (nonce[0] === "0" ? "1" : "0") + nonce.slice(1) });
    s.deadline(false);
    s.attempt({ input: structuredClone(args) });
    s.attempt();
  });
  await scenario(async s => { await s.issue(); s.decline(); s.attempt(); });
  await scenario(async s => { await s.issue(); s.deadline(true); s.attempt(); s.attempt(); });
  for (const changed of [
    { input: { ...args, arguments: { month: 2 } } },
    { servers: { ...table, servers: { shop: { command: "other" } } } },
    { save: { downloads: "/changed" } },
  ]) {
    await scenario(async s => { await s.issue(); s.attempt(changed); s.attempt(); });
  }
  return traces;
}
