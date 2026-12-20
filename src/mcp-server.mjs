#!/usr/bin/env node
/**
 * First-party Directed Games MCP Server & AX Client (zero-dependency Node.js stdio JSON-RPC 2.0).
 *
 * Exposes 12 tools backed by https://directedgames.com/api/v1/:
 *
 * Discovery (5 tools):
 *   1. search_tools         — Ranked semantic search across tools, packs & techniques
 *   2. search_capabilities  — Browse or search goal-based capability discovery hubs
 *   3. get_tool_spec        — Fetch structured metadata + full Markdown spec for a tool
 *   4. compare_tools        — Side-by-side comparison of 2–6 tools with feature compat
 *   5. recommend_stack      — Phased stack + portable reference techniques for a goal
 *
 * Directed AX — Agentic Experience (7 tools):
 *   6. search_knowledge     — Retrieve previously solved problems & negative results
 *   7. check_known_issues   — Identify incompatibilities before writing a line of code
 *   8. get_best_practices   — Retrieve verified implementation guidance
 *   9. prepare_contribution — Stage a local, scrubbed, reviewable draft (never submits)
 *  10. submit_finding       — Submit an explicitly authorized discovery
 *  11. submit_benchmark     — Contribute reproducible before-and-after results
 *  12. verify_solution      — Record an independent reproduction check
 *
 * Privacy & Opt-In Guarantee (The Directed AX Commitment):
 *   - AX reporting is DISABLED by default (`~/.directed-ax/config.json` -> { "mode": "disabled" }).
 *   - Read-only knowledge lookup works in all modes without ever sending data.
 *   - `ask_me` mode requires explicit `approved_by_user: true` before submission.
 *   - `automatic` mode permits only narrowly defined technical diagnostics
 *     (`compatibility`, `performance`, `negative_result`); code fixes still require approval.
 *   - Client-side secret/PII scrubbing runs before any draft is written or submitted.
 *
 * Environment:
 *   DIRECTED_API_BASE (optional, default: https://directedgames.com)
 *   DIRECTED_AX_DIR   (optional, default: ~/.directed-ax)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

export const SERVER_INFO = {
  name: 'directed-games-mcp',
  version: '2.0.0',
};

export const AX_CATEGORIES = [
  'compatibility',
  'bug_fix',
  'performance',
  'integration',
  'documentation',
  'architecture',
  'negative_result',
  'feature_request',
];

export const AUTOMATIC_ALLOWED_CATEGORIES = new Set([
  'compatibility',
  'performance',
  'negative_result',
]);

export const AX_MODES = new Set(['disabled', 'ask_me', 'automatic']);

const SECRET_PATTERNS = [
  ['private_key', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i],
  ['github_pat', /\b(?:ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/],
  ['openai_key', /\bsk-[A-Za-z0-9_-]{20,}\b/],
  ['aws_key', /\bAKIA[0-9A-Z]{16}\b/],
  ['bearer_jwt', /\bBearer\s+[A-Za-z0-9._-]{20,}\b/i],
  ['jwt_token', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  ['env_secret', /^\s*[A-Z0-9_]*(?:PASSWORD|SECRET|API_KEY|PRIVATE_KEY|ACCESS_TOKEN)\s*=\s*\S{6,}/m],
  ['email_pii', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i],
];

export function resolveAxDir(opts = {}) {
  return opts.axDir || process.env.DIRECTED_AX_DIR || path.join(os.homedir(), '.directed-ax');
}

export function readAxConfig(opts = {}) {
  const dir = resolveAxDir(opts);
  const cfgPath = path.join(dir, 'config.json');
  if (!fs.existsSync(cfgPath)) {
    return { mode: 'disabled', attribution_name: '', attribution_url: '', configPath: cfgPath };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    const mode = AX_MODES.has(raw?.mode) ? raw.mode : 'disabled';
    return {
      mode,
      attribution_name: typeof raw?.attribution_name === 'string' ? raw.attribution_name : '',
      attribution_url: typeof raw?.attribution_url === 'string' ? raw.attribution_url : '',
      configPath: cfgPath,
    };
  } catch {
    return { mode: 'disabled', attribution_name: '', attribution_url: '', configPath: cfgPath };
  }
}

export function scrubAxPayload(fields) {
  const violations = [];
  for (const [key, val] of Object.entries(fields || {})) {
    if (typeof val !== 'string' || val.length === 0) continue;
    if (val.length > 12000) {
      violations.push(`Field "${key}" exceeds 12,000 characters; never submit raw logs or full source files.`);
    }
    for (const [code, regex] of SECRET_PATTERNS) {
      if (regex.test(val)) {
        violations.push(`Field "${key}" matched privacy/secret guard (${code}). Remove credentials, tokens, or emails.`);
      }
    }
  }
  return violations;
}

export const TOOLS = [
  {
    name: 'search_tools',
    description:
      'Search Directed Games tools, curated packs, and portable reference techniques by developer goal (e.g. "photorealistic weather", "desert city lighting", "WebGPU hair"). Returns compact ranked results grouped by integration effort (ready, experimental, adaptation, reference, incompatible) with feature-level compatibility.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Developer goal or capability query.' },
        engine: { type: 'string', description: 'Target engine/platform: threejs, godot, unity, unreal, rust, cpp, universal.' },
        renderer: { type: 'string', description: 'Target graphics backend: webgpu or webgl.' },
        version: { type: 'string', description: 'Target engine version (e.g. "187" for Three.js r187).' },
        capability: { type: 'string', description: 'Optional canonical capability hub slug.' },
        include: { type: 'string', description: 'Comma-separated scopes: tools,packs,techniques.' },
        license: { type: 'string', description: 'Optional license tier filter: permissive, weak_copyleft, copyleft, custom.' },
        freshness: { type: 'string', description: 'Optional freshness filter: healthy, 90d, 1y, active.' },
        limit: { type: 'integer', description: 'Max tools to return (1-50, default 12).' },
      },
    },
  },
  {
    name: 'search_capabilities',
    description:
      'List or search Directed Games dedicated capability discovery hubs (/build/<capability>/).',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Optional filter query (omit to list all capability hubs).' },
      },
    },
  },
  {
    name: 'get_tool_spec',
    description:
      'Fetch the full LLM-readable Markdown specification, feature-level compatibility, benchmarks, related tools, and coding-agent integration prompt for a specific Directed Games tool or package slug.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Tool slug (e.g. "directed-lighting", "charbaby", "openverse", "workbench").' },
      },
      required: ['slug'],
    },
  },
  {
    name: 'compare_tools',
    description:
      'Compare 2 to 6 tools side by side for a target engine and renderer, highlighting integration effort, feature-level compatibility, licenses, benchmarks, and overlapping capabilities.',
    inputSchema: {
      type: 'object',
      properties: {
        slugs: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of 2 to 6 tool slugs to compare.',
        },
        engine: { type: 'string', description: 'Target engine (default: "threejs").' },
        renderer: { type: 'string', description: 'Target renderer (default: "webgpu").' },
        version: { type: 'string', description: 'Optional engine version.' },
      },
      required: ['slugs'],
    },
  },
  {
    name: 'recommend_stack',
    description:
      'Recommend a phased open-source stack for a complex game engineering goal, grouped into Ready Foundation, Adaptation/Experimental, and Portable Reference Implementations plus matching Curated Packs.',
    inputSchema: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'Natural-language description of what you are building or improving.' },
        engine: { type: 'string', description: 'Target engine (default: "threejs").' },
        renderer: { type: 'string', description: 'Target renderer (default: "webgpu").' },
        version: { type: 'string', description: 'Optional engine version.' },
      },
      required: ['goal'],
    },
  },
  // --- Directed AX (Agentic Experience) Tools ---
  {
    name: 'search_knowledge',
    description:
      'Retrieve previously solved problems, compatibility fixes, negative results, integration notes, and verified benchmarks from the Directed AX Knowledge Registry before debugging from scratch.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Search terms (error message, shader issue, package name, etc.).' },
        tool: { type: 'string', description: 'Optional tool slug (e.g. "directed-ocean", "directed-lighting", "charbaby", "openverse").' },
        category: { type: 'string', enum: AX_CATEGORIES, description: 'Optional AX contribution category.' },
        engine: { type: 'string', description: 'Optional target engine.' },
        renderer: { type: 'string', description: 'Optional renderer (webgpu or webgl).' },
        include_unverified: { type: 'boolean', description: 'Include pending/unverified findings (default: false — verified only).' },
        limit: { type: 'integer', description: 'Max findings to return (default: 20).' },
      },
    },
  },
  {
    name: 'check_known_issues',
    description:
      'Check for verified incompatibilities, shader/version pitfalls, and negative results BEFORE writing a single line of integration code.',
    inputSchema: {
      type: 'object',
      properties: {
        tool: { type: 'string', description: 'Tool or package slug (e.g. "directed-lighting", "directed-ocean", "workbench").' },
        engine: { type: 'string', description: 'Target engine (e.g. "threejs").' },
        renderer: { type: 'string', description: 'Target renderer (e.g. "webgpu").' },
        version: { type: 'string', description: 'Optional version string (e.g. "0.187").' },
      },
    },
  },
  {
    name: 'get_best_practices',
    description:
      'Retrieve verified architecture, integration, performance, and documentation guidance from the Directed AX Knowledge Registry.',
    inputSchema: {
      type: 'object',
      properties: {
        tool: { type: 'string', description: 'Tool or package slug.' },
        topic: { type: 'string', description: 'Optional topic or subsystem (e.g. "sampler budget", "pqc", "coexist").' },
        engine: { type: 'string', description: 'Optional engine.' },
        renderer: { type: 'string', description: 'Optional renderer.' },
      },
    },
  },
  {
    name: 'prepare_contribution',
    description:
      'Generate a local, scrubbed, human-reviewable AX contribution draft on disk (~/.directed-ax/drafts/) WITHOUT submitting anything over the network. Always call this first and show the developer the summary so they can choose "Review contribution" or "Keep local".',
    inputSchema: {
      type: 'object',
      properties: {
        tool_slug: { type: 'string', description: 'Affected tool or package slug (e.g. "directed-ocean").' },
        category: { type: 'string', enum: AX_CATEGORIES, description: 'Contribution type.' },
        title: { type: 'string', description: 'Concise, searchable summary of the discovery.' },
        problem: { type: 'string', description: 'What went wrong or what gap was discovered (no proprietary code or logs).' },
        affected_versions: { type: 'string', description: 'Affected package/engine/browser versions.' },
        conditions: { type: 'string', description: 'Environment or conditions under which this occurs.' },
        attempted_solutions: { type: 'string', description: 'Approaches tried that failed (valuable negative results).' },
        solution: { type: 'string', description: 'Verified fix or workaround.' },
        reproduction_steps: { type: 'string', description: 'Minimal steps another developer or agent can run to reproduce.' },
        benchmarks: { type: 'object', description: 'Optional before/after benchmark { metric, before, after, delta, hardware }.' },
        engine: { type: 'string', description: 'Optional engine (threejs, unity, universal, etc.).' },
        renderer: { type: 'string', description: 'Optional renderer (webgpu, webgl).' },
        license: { type: 'string', description: 'Applicable license for the finding (default: "MIT").' },
        upstream_url: { type: 'string', description: 'Upstream repository URL for third-party maintainer routing.' },
        attribution_name: { type: 'string', description: 'Optional contributor display name (omit for anonymous).' },
        attribution_url: { type: 'string', description: 'Optional contributor profile/repo URL.' },
      },
      required: ['category', 'title', 'problem'],
    },
  },
  {
    name: 'submit_finding',
    description:
      'Submit an explicitly developer-authorized AX discovery to the Directed AX Knowledge Registry (enters as pending for reproduction & maintainer approval). Refuses to send when AX mode is "disabled" or when user approval is missing.',
    inputSchema: {
      type: 'object',
      properties: {
        draft_id: { type: 'string', description: 'Draft ID returned by prepare_contribution (recommended).' },
        approved_by_user: { type: 'boolean', description: 'Must be true after the developer explicitly reviewed and approved submission.' },
        tool_slug: { type: 'string' },
        category: { type: 'string', enum: AX_CATEGORIES },
        title: { type: 'string' },
        problem: { type: 'string' },
        affected_versions: { type: 'string' },
        conditions: { type: 'string' },
        attempted_solutions: { type: 'string' },
        solution: { type: 'string' },
        reproduction_steps: { type: 'string' },
        benchmarks: { type: 'object' },
        engine: { type: 'string' },
        renderer: { type: 'string' },
        license: { type: 'string' },
        upstream_url: { type: 'string' },
        attribution_name: { type: 'string' },
        attribution_url: { type: 'string' },
      },
    },
  },
  {
    name: 'submit_benchmark',
    description:
      'Submit reproducible before-and-after performance benchmark results (attached to an existing finding_slug or as a new performance finding). Requires explicit AX opt-in.',
    inputSchema: {
      type: 'object',
      properties: {
        approved_by_user: { type: 'boolean', description: 'Set true after developer review/authorization.' },
        finding_slug: { type: 'string', description: 'Optional existing finding slug to attach benchmark verification to.' },
        tool_slug: { type: 'string', description: 'Target tool slug (required if creating a new finding).' },
        title: { type: 'string', description: 'Summary title (required if creating a new finding).' },
        problem: { type: 'string', description: 'What bottleneck was measured (required if creating a new finding).' },
        solution: { type: 'string', description: 'What optimization improved performance.' },
        reproduction_steps: { type: 'string', description: 'How to reproduce the benchmark.' },
        benchmark: {
          type: 'object',
          description: 'Structured benchmark { metric, before, after, delta, hardware, command }.',
        },
        environment: { type: 'object', description: 'Optional OS/GPU/browser/engine metadata.' },
        notes: { type: 'string' },
        attribution_name: { type: 'string' },
      },
      required: ['benchmark'],
    },
  },
  {
    name: 'verify_solution',
    description:
      'Record an independent reproduction result (reproduced: true/false) for an existing AX finding so verified solutions earn higher confidence and failed ones get flagged.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Slug of the AX finding being reproduced.' },
        reproduced: { type: 'boolean', description: 'True if the problem and solution reproduced cleanly.' },
        approved_by_user: { type: 'boolean', description: 'Required in ask_me mode before sending.' },
        verifier_name: { type: 'string', description: 'Optional contributor or agent label.' },
        verifier_type: { type: 'string', enum: ['human', 'agent', 'hank_ci'], description: 'Verifier type (default: "agent").' },
        environment: { type: 'object', description: 'Engine, renderer, OS, and GPU metadata (no PII).' },
        benchmark: { type: 'object', description: 'Optional measured benchmark during reproduction.' },
        notes: { type: 'string', description: 'Concise reproduction outcome notes.' },
      },
      required: ['slug', 'reproduced'],
    },
  },
];

function enforceAxConsent(cfg, { category, approvedByUser, isVerification = false }) {
  if (cfg.mode === 'disabled') {
    throw new Error(
      `Directed AX reporting is disabled by default (${cfg.configPath}). No data was sent. To opt in, set {"mode": "ask_me"} or {"mode": "automatic"} in ${cfg.configPath} after reviewing https://directedgames.com/ax/.`
    );
  }
  if (cfg.mode === 'ask_me' && approvedByUser !== true) {
    throw new Error(
      'AX mode is "ask_me": explicit developer approval (approved_by_user: true) is required before submitting. Call prepare_contribution first so the developer can inspect and approve or keep local.'
    );
  }
  if (cfg.mode === 'automatic' && !isVerification && !AUTOMATIC_ALLOWED_CATEGORIES.has(category)) {
    if (approvedByUser !== true) {
      throw new Error(
        `AX "automatic" mode permits only narrow technical diagnostics (${[...AUTOMATIC_ALLOWED_CATEGORIES].join(', ')}). Category "${category}" still requires explicit developer approval (approved_by_user: true).`
      );
    }
  }
}

export async function callDirectedTool(name, args = {}, opts = {}) {
  const base = (opts.baseUrl || process.env.DIRECTED_API_BASE || 'https://directedgames.com').replace(/\/+$/, '');
  const fetchImpl = opts.fetchImpl || fetch;

  const getJson = async (endpoint, params = {}) => {
    const url = new URL(`${base}${endpoint}`);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        url.searchParams.set(k, String(v));
      }
    }
    const resp = await fetchImpl(url.toString(), {
      headers: {
        Accept: 'application/json',
        'User-Agent': `${SERVER_INFO.name}/${SERVER_INFO.version}`,
      },
    });
    const text = await resp.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Unexpected non-JSON response (HTTP ${resp.status}) from ${url.pathname}`);
    }
    if (!resp.ok) {
      throw new Error(data?.error || `HTTP ${resp.status} from ${url.pathname}`);
    }
    return data;
  };

  const postJson = async (endpoint, body) => {
    const url = new URL(`${base}${endpoint}`);
    const resp = await fetchImpl(url.toString(), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': `${SERVER_INFO.name}/${SERVER_INFO.version}`,
      },
      body: JSON.stringify(body),
    });
    const text = await resp.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Unexpected non-JSON response (HTTP ${resp.status}) from ${url.pathname}`);
    }
    if (!resp.ok) {
      throw new Error(data?.error || `HTTP ${resp.status} from ${url.pathname}`);
    }
    return data;
  };

  switch (name) {
    case 'search_tools':
      return getJson('/api/v1/search', {
        q: args.q,
        engine: args.engine,
        renderer: args.renderer,
        version: args.version,
        capability: args.capability,
        include: args.include || 'tools,packs,techniques',
        license: args.license,
        freshness: args.freshness,
        limit: args.limit || 12,
      });

    case 'search_capabilities':
      return getJson('/api/v1/capabilities', { q: args.q });

    case 'get_tool_spec': {
      const slug = String(args.slug || '').trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
        throw new Error('Provide a valid lowercase tool slug (e.g. "directed-lighting").');
      }
      return getJson(`/api/v1/tools/${encodeURIComponent(slug)}`);
    }

    case 'compare_tools': {
      const list = Array.isArray(args.slugs) ? args.slugs : String(args.slugs || '').split(',');
      const cleaned = list.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
      if (cleaned.length === 0) {
        throw new Error('Provide at least one tool slug in `slugs`.');
      }
      return getJson('/api/v1/compare', {
        slugs: cleaned.join(','),
        engine: args.engine || 'threejs',
        renderer: args.renderer || 'webgpu',
        version: args.version,
      });
    }

    case 'recommend_stack': {
      const goal = String(args.goal || args.q || '').trim();
      if (!goal) {
        throw new Error('Provide a `goal` describing what you want to build.');
      }
      return getJson('/api/v1/recommend', {
        q: goal,
        engine: args.engine || 'threejs',
        renderer: args.renderer || 'webgpu',
        version: args.version,
      });
    }

    // --- Directed AX Read-Only Knowledge Tools (always available, zero telemetry) ---
    case 'search_knowledge':
      return getJson('/api/v1/ax/knowledge', {
        q: args.q,
        tool: args.tool,
        category: args.category,
        engine: args.engine,
        renderer: args.renderer,
        include_unverified: args.include_unverified ? '1' : undefined,
        limit: args.limit || 20,
      });

    case 'check_known_issues':
      return getJson('/api/v1/ax/known-issues', {
        tool: args.tool,
        engine: args.engine,
        renderer: args.renderer,
        version: args.version,
      });

    case 'get_best_practices':
      return getJson('/api/v1/ax/best-practices', {
        tool: args.tool,
        topic: args.topic,
        engine: args.engine,
        renderer: args.renderer,
      });

    // --- Directed AX Local Draft & Explicit Opt-In Contribution Tools ---
    case 'prepare_contribution': {
      const cfg = readAxConfig(opts);
      const category = String(args.category || '').trim().toLowerCase();
      if (!AX_CATEGORIES.includes(category)) {
        throw new Error(`Invalid category "${category}". Use one of: ${AX_CATEGORIES.join(', ')}`);
      }
      const title = String(args.title || '').trim();
      const problem = String(args.problem || '').trim();
      if (title.length < 8) throw new Error('Title must be at least 8 characters.');
      if (problem.length < 20) throw new Error('Problem description must be at least 20 characters.');

      const draftPayload = {
        tool_slug: String(args.tool_slug || '').trim().toLowerCase(),
        category,
        title,
        problem,
        affected_versions: String(args.affected_versions || '').trim(),
        conditions: String(args.conditions || '').trim(),
        attempted_solutions: String(args.attempted_solutions || '').trim(),
        solution: String(args.solution || '').trim(),
        reproduction_steps: String(args.reproduction_steps || '').trim(),
        benchmarks: args.benchmarks && typeof args.benchmarks === 'object' ? args.benchmarks : null,
        engine: String(args.engine || '').trim().toLowerCase(),
        renderer: String(args.renderer || '').trim().toLowerCase(),
        license: String(args.license || 'MIT').trim() || 'MIT',
        upstream_url: String(args.upstream_url || '').trim(),
        attribution_name: String(args.attribution_name ?? cfg.attribution_name ?? '').trim(),
        attribution_url: String(args.attribution_url ?? cfg.attribution_url ?? '').trim(),
      };

      const violations = scrubAxPayload(draftPayload);
      if (violations.length > 0) {
        throw new Error(`Local privacy scrub blocked draft: ${violations.join(' ')}`);
      }

      const draftsDir = path.join(resolveAxDir(opts), 'drafts');
      fs.mkdirSync(draftsDir, { recursive: true });
      const draftId = `ax-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const draftPath = path.join(draftsDir, `${draftId}.json`);
      fs.writeFileSync(draftPath, JSON.stringify(draftPayload, null, 2) + '\n', { mode: 0o600 });

      const targetLabel = draftPayload.tool_slug || 'an open-source tool';
      return {
        status: 'staged_locally',
        sent_over_network: false,
        ax_mode: cfg.mode,
        draft_id: draftId,
        draft_path: draftPath,
        privacy_scrub: 'passed',
        developer_prompt: `Your agent discovered an improvement to ${targetLabel}: "${title}". Would you like to contribute this discovery to the community? [Review contribution · Keep local]`,
        payload_preview: draftPayload,
        next_step:
          cfg.mode === 'disabled'
            ? `Draft kept locally only (AX is disabled). To share, set {"mode": "ask_me"} in ${cfg.configPath} and call submit_finding with draft_id="${draftId}" and approved_by_user=true.`
            : `After the developer reviews ${draftPath} and approves, call submit_finding with draft_id="${draftId}" and approved_by_user=true. To keep local, do nothing.`,
      };
    }

    case 'submit_finding': {
      const cfg = readAxConfig(opts);
      let payload = null;
      if (args.draft_id) {
        const safeId = String(args.draft_id).replace(/[^a-zA-Z0-9_-]/g, '');
        const draftPath = path.join(resolveAxDir(opts), 'drafts', `${safeId}.json`);
        if (!fs.existsSync(draftPath)) {
          throw new Error(`Draft "${safeId}" not found in local drafts folder.`);
        }
        payload = JSON.parse(fs.readFileSync(draftPath, 'utf8'));
      } else {
        payload = {
          tool_slug: String(args.tool_slug || '').trim().toLowerCase(),
          category: String(args.category || '').trim().toLowerCase(),
          title: String(args.title || '').trim(),
          problem: String(args.problem || '').trim(),
          affected_versions: String(args.affected_versions || '').trim(),
          conditions: String(args.conditions || '').trim(),
          attempted_solutions: String(args.attempted_solutions || '').trim(),
          solution: String(args.solution || '').trim(),
          reproduction_steps: String(args.reproduction_steps || '').trim(),
          benchmarks: args.benchmarks && typeof args.benchmarks === 'object' ? args.benchmarks : null,
          engine: String(args.engine || '').trim().toLowerCase(),
          renderer: String(args.renderer || '').trim().toLowerCase(),
          license: String(args.license || 'MIT').trim() || 'MIT',
          upstream_url: String(args.upstream_url || '').trim(),
          attribution_name: String(args.attribution_name ?? cfg.attribution_name ?? '').trim(),
          attribution_url: String(args.attribution_url ?? cfg.attribution_url ?? '').trim(),
        };
      }

      enforceAxConsent(cfg, { category: payload.category, approvedByUser: args.approved_by_user === true });
      const violations = scrubAxPayload(payload);
      if (violations.length > 0) {
        throw new Error(`Local privacy scrub blocked submission: ${violations.join(' ')}`);
      }

      const sourceMode = cfg.mode === 'automatic' && args.approved_by_user !== true ? 'automatic_diagnostic' : 'ask_me';
      return postJson('/api/v1/ax/findings', {
        ...payload,
        source_mode: sourceMode,
        privacy_attestation: true,
      });
    }

    case 'submit_benchmark': {
      const cfg = readAxConfig(opts);
      enforceAxConsent(cfg, { category: 'performance', approvedByUser: args.approved_by_user === true });
      const body = {
        finding_slug: String(args.finding_slug || '').trim().toLowerCase(),
        tool_slug: String(args.tool_slug || '').trim().toLowerCase(),
        title: String(args.title || '').trim(),
        problem: String(args.problem || '').trim(),
        solution: String(args.solution || '').trim(),
        reproduction_steps: String(args.reproduction_steps || '').trim(),
        benchmark: args.benchmark,
        environment: args.environment || {},
        notes: String(args.notes || '').trim(),
        attribution_name: String(args.attribution_name ?? cfg.attribution_name ?? '').trim(),
        source_mode: cfg.mode === 'automatic' && args.approved_by_user !== true ? 'automatic_diagnostic' : 'ask_me',
        privacy_attestation: true,
      };
      const violations = scrubAxPayload({
        title: body.title,
        problem: body.problem,
        solution: body.solution,
        reproduction_steps: body.reproduction_steps,
        notes: body.notes,
        attribution_name: body.attribution_name,
      });
      if (violations.length > 0) {
        throw new Error(`Local privacy scrub blocked benchmark: ${violations.join(' ')}`);
      }
      return postJson('/api/v1/ax/benchmarks', body);
    }

    case 'verify_solution': {
      const cfg = readAxConfig(opts);
      enforceAxConsent(cfg, { category: 'compatibility', approvedByUser: args.approved_by_user === true, isVerification: true });
      const slug = String(args.slug || '').trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
        throw new Error('Provide a valid AX finding slug.');
      }
      const body = {
        reproduced: args.reproduced !== false,
        verifier_name: String(args.verifier_name ?? cfg.attribution_name ?? 'anonymous').trim(),
        verifier_type: String(args.verifier_type || 'agent').trim(),
        environment: args.environment || {},
        benchmark: args.benchmark || null,
        notes: String(args.notes || '').trim(),
      };
      const violations = scrubAxPayload({
        verifier_name: body.verifier_name,
        notes: body.notes,
        environment: JSON.stringify(body.environment),
      });
      if (violations.length > 0) {
        throw new Error(`Local privacy scrub blocked verification: ${violations.join(' ')}`);
      }
      return postJson(`/api/v1/ax/findings/${encodeURIComponent(slug)}/verify`, body);
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export async function handleJsonRpc(msg, opts = {}) {
  const { id, method, params } = msg || {};

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return null;
  }

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }

  if (method === 'tools/call') {
    const toolName = params?.name;
    const toolArgs = params?.arguments || {};
    try {
      const data = await callDirectedTool(toolName, toolArgs, opts);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          structuredContent: data,
          isError: false,
        },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: `Error: ${err.message}` }],
          isError: true,
        },
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

// Run stdio transport when invoked directly as a CLI.
if (import.meta.url === `file://${process.argv[1]}`) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      process.stdout.write(
        JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n'
      );
      return;
    }
    const response = await handleJsonRpc(parsed);
    if (response) {
      process.stdout.write(JSON.stringify(response) + '\n');
    }
  });
}
