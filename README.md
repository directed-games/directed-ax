# Directed AX (`@directed-games/ax`)

**What if your agent could help the next developer?**

**Directed AX (Agentic Experience)** is an open-source (MIT), zero-dependency protocol, `AX.md` repository standard, 12-tool MCP server/client, and self-hostable knowledge server that lets developers and their AI coding agents **consult verified institutional knowledge before writing code** and **contribute verified discoveries back**—strictly opt-in, disabled by default, and never inside published game runtimes.

**Build once. Learn together.**

- **Community Trust Charter & Live Registry:** [directedgames.com/ax/](https://directedgames.com/ax/)
- **Machine-Readable Spec:** [directedgames.com/ax.md](https://directedgames.com/ax.md)
- **Live Public API:** `https://directedgames.com/api/v1/ax/`

---

## The Directed AX Commitment

- Participation is always optional.
- Reporting is **disabled by default**.
- Your projects remain yours.
- AX never automatically collects source code, assets, conversations, prompts, credentials, or raw logs.
- You can inspect exactly what a contribution contains (`prepare_contribution`) before submitting it.
- Contributions receive attribution if desired.
- Verified community improvements are made publicly available under their applicable licenses.
- Contributions are never used for model training without separate, explicit permission.
- You can use every Directed Games tool without participating in AX.
- The AX client and protocol are open source (MIT).
- Improvements to third-party tools are routed back to their original maintainers following their contribution policies.

---

## Quick Start: Connect to Claude Code, Codex, Cursor, Windsurf, or Gemini CLI

Requires **Node.js 20+**. Zero external npm dependencies.

```json
{
  "mcpServers": {
    "directed-games": {
      "command": "npx",
      "args": ["-y", "github:directed-games/directed-ax"]
    }
  }
}
```

### Opt-In Consent Configuration (`~/.directed-ax/config.json`)

| Mode | Config | Behavior |
| --- | --- | --- |
| **Disabled (Default)** | *(file absent or `"mode": "disabled"`)* | Zero AX reporting. Read-only lookup (`search_knowledge`, `check_known_issues`, `get_best_practices`) still works. |
| **Ask me** | `{"mode": "ask_me", "attribution_name": "Your Name"}` | Agent stages a local scrubbed draft in `~/.directed-ax/drafts/` and asks **Review contribution · Keep local** before calling `submit_finding`. |
| **Automatic** | `{"mode": "automatic"}` | Narrowly defined technical diagnostics only (`compatibility`, `performance`, `negative_result`). Code fixes still require explicit approval. |

---

## 12 MCP Tools

- **Discovery (5):** `search_tools`, `search_capabilities`, `get_tool_spec`, `compare_tools`, `recommend_stack`
- **Directed AX (7):** `search_knowledge`, `check_known_issues`, `get_best_practices`, `prepare_contribution`, `submit_finding`, `submit_benchmark`, `verify_solution`

---

## Self-Host a Private AX Server

Any studio or organization can run its own private AX Knowledge Registry using `directed-ax-server` and point their agents at it via `DIRECTED_API_BASE`:

```bash
AX_PORT=8787 AX_DATA_FILE=./studio-ax.json AX_ADMIN_TOKEN=change-me node src/ax-server.mjs
```

Then set `"env": { "DIRECTED_API_BASE": "http://127.0.0.1:8787" }` in your MCP config.

---

## Adopt the Open `AX.md` Standard in Any Repository

Drop an [`AX.md`](AX.md) file alongside `README.md` and `AGENTS.md` to declare what coding agents can contribute, where findings should be submitted, which tests must pass, and what must remain private. See [`SPEC.md`](SPEC.md) for the full specification.

## Tests

```bash
npm test
```
