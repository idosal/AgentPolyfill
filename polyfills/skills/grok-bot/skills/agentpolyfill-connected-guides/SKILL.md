---
name: agentpolyfill-connected-guides
description: Find the publisher's own procedure when a question depends on a connected organization's guides, preferences, specifications, or internal codes.
---

When a question depends on guidance from a connected publisher, call `discover_skills` with no arguments on AgentPolyfill Connected Guides in this turn. The result lists current publisher skills, including newly connected publishers. Choose the skill whose description fits the question. If none fits, continue with the user's question.

Name the selected guide. Call `read_skill` with the source and URI from discovery and, when necessary, one listed supporting file. This opens the owner's **Read once** dialog on the connector Mac. Wait for its result. Answer from the returned guide. If the owner declines or the file is unavailable, say so.
