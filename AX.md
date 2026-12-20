# AX — Agentic Experience Guidelines (`directed-games/directed-ax`)

## Knowledge Lookup (Before Writing Code)
- Known issues: `GET https://directedgames.com/api/v1/ax/known-issues?tool=directed-ax`
- Best practices: `GET https://directedgames.com/api/v1/ax/best-practices?tool=directed-ax`

## What Agents Can Contribute
- MCP transport compatibility findings across Claude Code, Codex, Cursor, Windsurf, and Gemini CLI
- Additional secret/PII scrub patterns and false-positive fixes
- Self-hosted AX server benchmarks, adapter notes, and negative results
- Documentation and `AX.md` standard clarifications

## Where Findings Are Submitted
- Knowledge Registry: `https://directedgames.com/api/v1/ax/findings` (via `prepare_contribution` -> developer approval -> `submit_finding`)
- Upstream Issues / PRs: `https://github.com/directed-games/directed-ax/issues`

## Verification & Required Tests
- Every finding must include minimal reproduction steps and affected Node.js / MCP client versions.
- Required test command: `npm test`

## Privacy Boundaries (Must Remain Private)
- Never submit proprietary project source code, art assets, conversation transcripts, prompts, credentials, API keys, `.env` values, or personal emails.
- AX reporting is disabled by default and never executes inside published game runtimes.
