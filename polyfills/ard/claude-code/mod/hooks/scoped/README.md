# Author-scoped ARD tools

Import `scopedTools({ origins, registries, hostName }, fetchImpl?)` from
`./tools.ts` for hook adapters or from `polyfills/ard/codex/src/scoped/tools.ts`
for MCP. It returns tool definitions with a `run` handler. Pass the lists from
the author's `bundle.json`. Each empty or invalid list omits its tool. Muse
offers discovery only.

`ard_copy_discover({ domain })` reads the selected origin's ARD manifest, AI
Catalog, and page links. It checks linked catalogs and cards on that exact
origin and shows the results as text. Other origins, URLs with user information
and redirects are refused. Hook adapters can call
`createScopedDiscover(options, fetchImpl?)` directly. It returns a domain
handler or `undefined`. Hosts can supply the Server Cards `addCommand(plan,
remote)` formatter in the options to show their command for a checked remote.
The formatter must be pure. These tools have no configuration store.

`ard_copy_search({ query })` accepts a single line of up to 300 characters.
It refuses a model-supplied `registry` argument and ignores
`ARD_DISCOVERY_REGISTRY`. Each declared registry is a base URL. The tool
appends `/search` to its path and keeps its query string. The approval shows
the exact query and endpoints. An endpoint containing user information or
markup is refused. Registry results, card links and referrals appear as text.
The copy never fetches a result's URL or forwards the search to a referral.

Codex and Copilot use their MCP elicitation form. Antigravity must supply
`approveSearch(plan, args, ctx)` in the MCP options to redeem its approval
ticket for that search. Without it the handler refuses the call. A hook adapter calls
`tool.run(args, approve)`, where `approve(plan)` binds the host's approval for
this invocation to the exact query and endpoints and returns a promise for a
boolean. Only an explicit `true` permits a POST. A host with separate check
and run hooks can use `prepareScopedSearch(args, registries)` to get the same
approval question without sending anything. It returns `{ refuse }` or a frozen
plan with `query`, `endpoints`, `question`, and `followReferrals: false`.
Supply standard Fetch with manual redirect support. Claude Code's
`$.http.fetch` follows redirects internally and cannot supply this transport.

For a combined copy, spread `mergeScopes(members)` into the options. Members
supply their own `origins` and `registries` lists. Server Cards validates up
to 64 origins per member and merges them in declaration order.
`normalizeRegistries(list)` accepts up to three absolute HTTPS URLs, including
paths. HTTP is allowed on localhost, IPv4 loopback and `[::1]`. One invalid
entry or an oversized list contributes nothing from that list. The combined
copy keeps the first three distinct search endpoints in member order, the
full polyfill's limit on initial registries per search.
