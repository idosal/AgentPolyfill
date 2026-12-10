---
name: agentpolyfill-connected-guides
description: Find the publisher's own procedure when a question depends on a connected organization's guides, preferences, specifications, or internal codes.
---

When a question depends on guidance from a connected publisher, call `discover_skills` with no arguments on AgentPolyfill Connected Guides in this turn. The result lists current publisher skills, including newly connected publishers. Choose the skill whose description fits the question. If none fits, continue with the user's question.

Name the selected guide. If its source lists `prepare_public_skill_read`, use it with the selected source, URI and any needed listed reference. Call `read_public_skill` with the exact returned arguments so Grok can ask in chat. Go straight to that card without asking a separate yes/no question. Otherwise call `read_skill` with the source, URI and any needed reference for owner review. Answer from the returned guide. If the user declines or the guide is unavailable, continue without it.
