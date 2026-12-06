# Skills over MCP for Grok Bot

Grok Bot 1.3.0 selected a skill from a new public publisher on the first ordinary question in an existing conversation. The owner added the publisher once in **Connect apps**. The reader learned its address from the saved connector and asked on the Mac before fetching its guide. The first dialog expired. On the repeated question, one click released the file and Grok answered with its unique packing code. A separate ceramics trial missed its newly connected publisher on the first question. Treat first-question discovery as experimental.

The general native Grok skill tells the Bot how to find guidance. The reader lists actual MCP Skills at each discovered publisher and fetches the selected file after approval. This path creates zero individual skill entries in Grok’s library. The museum trial used a test observer restricted to the test publisher names.

**The general companion missed Hugging Face on the first question in a fresh Grok chat.** After the owner added `https://huggingface.co/mcp` in Connect apps, the observer opened the newly connected row. Grok displayed a public plugin card with 18 skills, including ZeroGPU. Its Website field gave a domain. The saved MCP address and transport were absent. The reader had zero publishers. Grok named the guide, reported it could not read it and gave no answer to the question. There was no approval or reader file request. That trial used the earlier reader. The current build can use the Website field to look up a public Server Card as described below. General first-question support remains experimental.

In the signed-in Hugging Face test, Grok accepted the normal `https://huggingface.co/mcp?login` connection. On the first question it answered from an `hf_fs` documentation search. It reported no native skill open and showed no file approval. The independent skills reader received an authorization challenge at that same URL. Grok exposes the signed-in publisher’s tools and keeps its OAuth credential on its backend. Authenticated Skills support would need a way to run the skill methods on that connection. [Grok’s account and connector model](https://docs.x.ai/grok-bot/computer-and-apps)

The existing draft generator is a manual import experiment. It sends one message per publisher to save catalog entries in the account-wide skill library. The owner-approved reader fetches the selected files on demand. Catalog changes require another review.

See the [host evidence and experiment instructions](../../../docs/muse-grok.md#native-grok-skills).

The owner-login build was tested separately in the same Bot. With the generic connector installed, Grok chose Hugging Face’s ZeroGPU skill on the first question to the multi-publisher build. The first approval expired. After one approved retry it fetched the guide and the quota reference and answered from both. Both reads followed the click. The previous direct Hugging Face connector had been removed. This used an existing Bot conversation.

## Set up once for new public connections

This experimental Mac app runs the reader and observes saved publishers in Grok. Install Node.js 22.18 or later in `/opt/homebrew/bin` or `/usr/local/bin`. Give the reader a public HTTPS address that forwards to `127.0.0.1:8787/mcp`. The HTTPS operator can see a file after you approve it.

1. Open **AgentPolyfill Connected Guides**. For a source build, install the Xcode command-line tools and run the command below from the kit root. The source build uses an ad-hoc signature for local testing. Grant the app's discovery helper Accessibility when macOS asks.
2. Save the general **agentpolyfill-connected-guides** skill in Grok once. Its text is in `polyfills/skills/grok-bot/skills/agentpolyfill-connected-guides/SKILL.md`. Add **AgentPolyfill Connected Guides** as a custom remote connector using the public HTTPS address. Click **Copy connector key** in the Mac app and paste the value into Grok's custom `Authorization` header within 90 seconds. Grok makes this connector available account-wide.
3. Open the full installed plugin list in Grok. Add a publisher in **Connect apps** normally. Keep Grok in front while the helper checks the saved connector. **Check publishers** in the Mac app shows the verified host, the number of discoverable skills, or the catalog error. The check reads metadata only.
4. In the Grok connector's **Tool permissions**, expand the tool group and set **Read public skill → Needs approval**. In the companion, check **I set Read public skill to Needs approval in Grok**. This enables in-chat reads for eligible public publishers discovered through Connect apps. The setting covers every such publisher on that connector.
5. Ask your question. Grok selects a guide and shows its permission card. **Details** shows the publisher, skill URI and any supporting file. **Not now** withholds the files. **Allow** reads that selection once. With the companion option off, or when the reader uses a saved publisher login, the owner sees **Read once** on the Mac. A read also checks the saved connection and the file digest. A protected catalog may report that the reader needs its own authorization.

```sh
mkdir -p "$HOME/Applications"
sh tools/muse-grok/test-support/grok-mac/build-companion.sh "$HOME/Applications/AgentPolyfill Connected Guides.app"
open "$HOME/Applications/AgentPolyfill Connected Guides.app"
```

The default profile is `~/Library/Application Support/AgentPolyfill/grok-publishers.json`. The app keeps the connector key in macOS Keychain and remembers eligible public URLs in an owner-only file next to the profile. Closing the app stops the reader.

After a restart, open the full installed list. The helper rechecks remembered publishers against their connected rows. If Grok leaves a details panel open without a return control, return to the list so it can check the next publisher. An exact saved URL or a verified public manifest can restore a route. The helper discards a changed saved address. A removal observed in the full list, lease expiry after eight hours, or caller disconnect cancels a pending read. Open the saved row to renew a lease. Use one Grok account per reader because the helper cannot detect every account switch or removal while the list is closed.

Eligible addresses include public HTTPS hosts at `/mcp`, `/api/mcp`, and supported versioned paths such as `/api/v2/mcp` and `/mcp/v3`, with an optional trailing slash and the exact `?login` flag. The reader rejects redirects and nonpublic resolved addresses. The flag selects the publisher endpoint. Access still depends on the authorization available to the reader.

[Watch a public skill read in Grok Bot 1.4.0](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/muse-grok/grok-skills-in-chat.mp4). The live segment shows the declined read. The final segment opens the saved approval and answer from the same conversation. The test publisher recorded zero reads on decline, then one read of the camera guide on approval.

### Run a dedicated public reader

For a standalone reader, put only operator-approved anonymous publishers in a sources file, set its connector key in `AGENTPOLYFILL_TOKEN`, and launch the bundled reader with `--http --config FILE --grok-chat-approval`. Set **Read public skill → Needs approval** in Grok before using it. The connector trusts Grok to enforce this setting. Anyone with the connector key can call it directly. Keep private endpoints and saved logins on the owner-approved path.

Grok can list skill descriptions and prepare a read without fetching any instruction files. The prepared request expires in five minutes, identifies the exact publisher, guide and optional listed reference, and checks the route and manifest again when used. A changed guide requires a new request. Grok can also ask a conversational question before showing its permission card. The file read waits for the permission card.

## Configure the reader’s own login

For a publisher that requires permission, authenticate the reader directly. This separate workflow can also run without the observer. Run the following from the extracted kit root.

```sh
cd polyfills/skills/grok-bot/owner-login
npm ci --ignore-scripts
profile="$HOME/Library/Application Support/AgentPolyfill/grok-publishers.json"
node cli.mjs add "$profile" huggingface 'https://huggingface.co/mcp?login' https://huggingface.co read-mcp
```

To run exclusively with explicitly configured publishers, use `PORT=8787 node cli.mjs serve "$profile"`. The reader reuses its Keychain grant. For additional public servers in this mode use `node cli.mjs add "$profile" LABEL HTTPS_URL`. For protected servers, append the issuer URL and required read scopes.

The reader supports HTTPS Streamable HTTP publishers with the MCP Skills extension and fingerprinted, top-level skill files. For login it supports exact protected-resource identifiers, OAuth protected-resource metadata, S256, dynamic client registration, bearer tokens and a loopback redirect. Authorization endpoints must share the configured issuer’s origin. The issuer can differ from the publisher. A tools-only server contributes no skill entries.

The reader stores each publisher’s credentials in macOS Keychain. Access renews when the publisher issues a refresh token. For reauthorization, run `node cli.mjs forget "$profile" LABEL` and then `node cli.mjs login "$profile" LABEL`. To disconnect a publisher, forget its local grant, remove its label from `sources` and `ownerLogins` in the roster, and revoke the grant in its account settings. To retire the connector itself, uninstall it in Grok, stop the reader and run `node cli.mjs forget-connector-key "$profile"`.
