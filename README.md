# AgentPolyfill recordings

The demo recordings (GIF and MP4) that the READMEs and
[agentpolyfill.com](https://agentpolyfill.com) show. They are kept on this
branch, not on `main`, so that installing a polyfill does not download them.

Each file keeps the path it is linked by:

- `docs/media/`: recordings the READMEs embed or link.
- `polyfills/events/claude-code/docs/media/`: the Events recordings for Claude Code.
- `site/public/media/`: the launch video and the cuts the site serves. The site
  build downloads them from a commit of this branch and checks each against
  the SHA-256 in `site/media.json` on `main`.

To add or replace a recording, see "Recordings" in
[CONTRIBUTING.md](https://github.com/idosal/AgentPolyfill/blob/main/CONTRIBUTING.md).
