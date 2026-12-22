# MCP Events for Grok Bot on servers that need a login

Grok can't lend its own sign-in to an extension, and a login shouldn't pass through a service. So for an MCP server that offers events only to someone signed in, such as Hugging Face, the user signs in once more on their Mac. The login stays in the Keychain, and a small helper asks the server for events with it.

## How it works

1. The user asks Grok to tell them about something on that server. Grok calls the [Events Cloud](../cloud), the user's own copy or the hosted one, which answers with a one-time code.
2. Grok copies the helper from the [AgentPolyfill plugin](../../../../plugins/grok-bot) to the user's Mac and runs it there with the code, through the Grok Bot app. Depending on the user's Grok settings, Grok may ask them to allow each first. There is nothing to download, and nothing for them to copy.
3. A page opens on their Mac. It says what will be watched, what the login may do, where it is kept and where the events go. They continue to the server's own sign-in page.
4. The helper installs itself and runs in the background. Once a minute it collects the watches Grok asked for, asks the server with `events/poll`, and hands back what happened, up to 100 events of a watch each time and the rest the next. Grok's routine reports it. If the Events Cloud refuses something, the other watches go on, and a notification on the Mac says what was refused.

Later watches on the same server need no new sign-in. The Mac has to be on and awake for events to arrive; after a sleep, the helper continues from where it was.

## What goes where

| | Kept | Sent to |
|---|---|---|
| The login (OAuth tokens) | This Mac's Keychain | Only the server it is for |
| The watch key | This Mac's Keychain, and the user's Grok routine | The Events Cloud |
| The watches and events | The Events Cloud, encrypted under the watch key | Grok |

- The login is separate from one the user has in Grok, under the client name "AgentPolyfill Events (this Mac)". Signing out of one doesn't end the other.
- Only permissions the user leaves ticked are asked for. A login that comes back with more is refused and revoked.
- The helper sends a server only `server/discover`, `events/list` and `events/poll`, and only to the address the user signed in to. The Events Cloud can't point a login at another server.
- The helper is the plugin's own file. The Events Cloud supplies its address and the code, and the plugin's skill tells Grok to run nothing else it returns.
- The code works once, for 15 minutes. Whether or not Grok asks before running the helper, its own page asks you to continue before anything is signed in: continue only if you just asked Grok for it, and Cancel saves nothing. If Grok asks, **Allow once** is enough: later watches and checks run no command. Grok sees what the command prints, which names the server and never includes a login.
- Like any item a Node program keeps in the Keychain, the login can be read by other programs running as the same user through the same Node.

## Commands

Ask Grok to sign out, or run these yourself:

```sh
cd ~/"Library/Application Support/AgentPolyfill/Grok Events"
node events.mjs status          # the servers this Mac is signed in to
node events.mjs disconnect      # sign out of all of them, or add a server's name for one
node events.mjs run             # watch in this window instead of in the background
```

`disconnect` removes the login from the Keychain, asks the server to revoke it, and removes the background item when no login is left. Deleting the data from Grok (`delete_my_data`) does the same within a minute.

## Limits

- **macOS, with Node 22.18 or newer.**
- **Grok Bot's app open on that Mac while signing in**, with its "Execution on this computer" setting not set to never. Afterwards the helper runs on its own.
- **Servers that let an app register itself** (OAuth dynamic client registration) and deliver events when asked (`poll`). Servers that only send webhooks aren't supported.
- **Hugging Face's `jobs` permission** also allows running Jobs; it has no read-only version. The helper only reads their status.
- If a host let an extension use its own connection, none of this would be needed: see [host change 1](../../../../docs/host-changes.md).

## Develop

```sh
npm test                                                      # from polyfills/events/grok-bot
PORT=8791 ORIGIN=https://<tunnel> node mac/test/publisher.mjs  # a test server that needs a login
HUB_URL=https://<events cloud> PUBLISHER_URL=https://<tunnel> node mac/test/e2e.mjs
```

`node plugins/grok-bot/build.mjs` builds it as one file, with the Keychain module for both kinds of Mac inside: `plugins/grok-bot/skills/agentpolyfill/scripts/events-helper.mjs`.
