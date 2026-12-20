# AX Protocol & `AX.md` Open Standard (v1.0)

`AX` (**Agentic Experience**) is an open, opt-in standard enabling AI coding agents and developers to:
1. Consult verified institutional knowledge **before** writing integration code.
2. Stage scrubbed, human-reviewable discoveries locally when they solve real bugs, incompatibilities, or performance bottlenecks.
3. Route verified improvements back to the open-source community and original upstream maintainers.

## 1. Core Principles (Trust Charter)
1. Reporting is **disabled by default** (`mode: "disabled"`).
2. AX lives strictly inside developer tools and agent integrations—**never** inside published application or game runtimes.
3. Every submission passes client-side AND server-side secret/PII scrubbing.
4. No unverified submission is ever recommended as verified truth; independent reproduction and maintainer approval are mandatory.
5. Contributions are never used for model training without separate, explicit permission.

## 2. Knowledge Record Schema

Every AX finding is a structured JSON record with:
- `tool_slug` — affected repository/package slug
- `category` — `compatibility` | `bug_fix` | `performance` | `integration` | `documentation` | `architecture` | `negative_result` | `feature_request`
- `title` & `problem` — concise summary and root-cause problem statement
- `affected_versions` — exact versions where the issue was observed
- `conditions` — OS, GPU, engine, renderer, or config conditions
- `attempted_solutions` — failed approaches / negative results
- `solution` — verified fix or workaround
- `reproduction_steps` — deterministic steps to reproduce
- `benchmarks` — optional before/after measurement (`metric`, `before`, `after`, `delta`, `hardware`, `command`)
- `verification_status` — `pending` | `reproducing` | `verified` | `unverified` | `upstream_forwarded` | `rejected`
- `attribution_name` / `attribution_url` — optional contributor credit
- `license` — applicable SPDX license (e.g. `MIT`, `GPL-3.0-or-later`, `CC-BY-4.0`)
- `last_reproduced_at` — UTC timestamp of latest verified reproduction

## 3. HTTP API (`/api/v1/ax/*`)
- `GET /api/v1/ax/knowledge`
- `GET /api/v1/ax/known-issues`
- `GET /api/v1/ax/best-practices`
- `GET /api/v1/ax/findings/{slug}`
- `POST /api/v1/ax/findings` (requires `privacy_attestation: true`)
- `POST /api/v1/ax/findings/{slug}/verify`
- `POST /api/v1/ax/benchmarks`
- `GET /api/v1/ax/spec`

## 4. `AX.md` File Convention
Repositories adopting AX place an `AX.md` file at repository root alongside `README.md` and `AGENTS.md` specifying:
1. Knowledge lookup endpoints to query before writing code.
2. Allowed contribution categories.
3. Submission target(s) and upstream issue/PR policies.
4. Verification criteria and required test commands.
5. Explicit privacy boundaries.
