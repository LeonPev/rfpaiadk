---
name: agent-builder
description: Use this when the user wants to create or modify agents that perform specific tasks within the Ayit ecosystem. 
---

## Agent Conventions

- Each builtin agent lives in `agents/<agent_name>/agent.py` and must export `root_agent`.
- Build builtin agents through `build_agent(...)` from `agents/ayit_common.py` unless the task explicitly requires a different construction path.
- User-visible prose returned by agents must remain in Hebrew for the right-to-left UI, while machine identifiers such as `artifactType` stay in English.
- Agent outputs are strict JSON. Preserve the contract in `agents/ayit_common.py` when changing prompts or output handling.
- If you add or rename a builtin agent module, update `scripts/check_agents.py` so validation still covers it.