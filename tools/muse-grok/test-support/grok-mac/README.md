# Saved publisher observer for the Grok Bot Mac test

The live test used this foreground-only Accessibility helper with Grok Bot 1.3.0. Start it before adding the disposable publisher. Open the installed connector list so it can capture a baseline. On returning from **Add plugin**, the helper expands the installed list and opens the newly connected test row. It checks the saved transport and source and emits the publisher’s public HTTPS address. Form fields and credentials are excluded.

Grok exposes the term and value of each saved field as consecutive children of a definition list. For example, the URL value is a sibling of the group containing the URL label. The regression test covers that layout, an expanded list without headings, neighboring connection statuses, the marketplace and ambiguous field values.

Run the checks and build the executable on a Mac with the Xcode command-line tools.

```sh
swiftc SavedPublisherScreen.swift ScreenTests.swift -o /tmp/grok-saved-screen-tests
/tmp/grok-saved-screen-tests
swiftc main.swift SavedPublisherScreen.swift -o /tmp/ObserveSavedPublisher
```

The live run placed the executable in the temporary **AgentPolyfill Discovery Test** app and granted that app Accessibility through System Settings. The observer exits after one verified addition. Its output is two newline-delimited JSON objects. The first marks the baseline. The second identifies the newly connected row and its saved URL. The test consumer validated that event and listed the two skills before updating the experimental reader’s private configuration.

This fixture recognizes connector names starting with `AgentPolyfill Discovery Test ` and anonymous HTTPS test tunnels ending in `/mcp`. The release reader and Grok’s built-in connector authorization are separate from the test’s one-shot discovery handoff.

The general reader uses the same saved-row parser. Launching the reader with `AGENTPOLYFILL_GROK_REMEMBER_URL=1` enables input capture in Grok’s Add connector form. After confirming a new public plugin, the observer can retain its entered address in a private per-profile cache. The URL must pass the existing public endpoint rules and match the installed Website origin. After restart the installed plugin details must be observed again. In `--follow-public` mode the observer accepts eligible new public HTTP connections regardless of display name. It emits in-memory snapshots and checks observed rows against the visible full inventory. Build the separate app with `sh build-observer.sh /path/to/new.app`. Its setup, tested scope and lifecycle limits are in the [Grok Skills guide](../../../../polyfills/skills/grok-bot/README.md).

On a public plugin detail page the observer recognizes one named connector in the Apps section. It pairs Website and Availability within the same Information list and retries while missing fields load. The reader verifies the specific marketplace connector manifest. A public Website alone cannot substitute an anonymous URL for a protected installation.

The regression suite replays a 12-row inventory that briefly shows three rows before a thirteenth appears. It checks that private skill rows are excluded, a delayed update retains the pre-install membership, simultaneous additions cannot select a publisher, and an unrelated Website cannot supply a missing field.
