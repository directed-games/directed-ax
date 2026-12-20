#!/usr/bin/env node
/**
 * Self-hostable Directed AX Reference Server (zero external dependencies, Node.js 20+).
 *
 * Lets any studio or open-source organization host its own private or public AX
 * Knowledge Registry implementing the exact Directed AX HTTP API (`/api/v1/ax/*`):
 *
 *   GET  /api/v1/ax/knowledge               Search verified (or all) findings
 *   GET  /api/v1/ax/known-issues            Pre-code compatibility & negative-result check
 *   GET  /api/v1/ax/best-practices          Verified implementation guidance
 *   GET  /api/v1/ax/findings/:slug          Single finding + verifications
 *   POST /api/v1/ax/findings                Submit finding (enters as pending)
 *   POST /api/v1/ax/findings/:slug/verify   Record independent reproduction
 *   POST /api/v1/ax/benchmarks              Submit reproducible benchmark
 *   POST /api/v1/ax/admin/moderate          Approve/reject finding (requires AX_ADMIN_TOKEN)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { AX_CATEGORIES, AUTOMATIC_ALLOWED_CATEGORIES, scrubAxPayload } from './mcp-server.mjs';

export function createAxStore(dataFile) {
  let state = { findings: [], verifications: [] };
  if (dataFile && fs.existsSync(dataFile)) {
    try {
      state = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    } catch {
      state = { findings: [], verifications: [] };
    }
  }

  const persist = () => {
    if (!dataFile) return;
    fs.mkdirSync(path.dirname(dataFile), { recursive: true });
    fs.writeFileSync(dataFile, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  };

  const fingerprint = (tool, category, title) =>
    crypto.createHash('sha256').update(`${tool}|${category}|${title.toLowerCase().replace(/\s+/g, ' ').trim()}`).digest('hex');

  const slugify = (text) =>
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 96) || 'finding';

  return {
    search({ q = '', tool = '', category = '', engine = '', renderer = '', status = '', include_unverified = false, limit = 20 } = {}) {
      const tokens = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
      const list = state.findings.filter((f) => {
        if (status === 'all') {
          if (f.verification_status === 'rejected') return false;
        } else if (status) {
          if (f.verification_status !== status) return false;
        } else if (include_unverified) {
          if (f.verification_status === 'rejected') return false;
        } else if (!['verified', 'upstream_forwarded'].includes(f.verification_status)) {
          return false;
        }
        if (tool && f.tool_slug !== tool) return false;
        if (category && f.category !== category) return false;
        if (engine && f.engine && f.engine !== engine) return false;
        if (renderer && f.renderer && f.renderer !== renderer) return false;
        if (tokens.length) {
          const hay = `${f.title} ${f.problem} ${f.solution} ${f.conditions} ${f.tool_slug} ${f.affected_versions}`.toLowerCase();
          if (!tokens.every((t) => hay.includes(t))) return false;
        }
        return true;
      });
      return { total: list.length, findings: list.slice(0, Math.max(1, Math.min(50, Number(limit) || 20))) };
    },

    knownIssues({ tool = '', engine = '', renderer = '', version = '' } = {}) {
      const res = this.search({ tool, engine, renderer, limit: 40 });
      const known_issues = res.findings.filter((f) => {
        if (!['compatibility', 'bug_fix', 'negative_result', 'documentation'].includes(f.category)) return false;
        if (version && f.affected_versions && !f.affected_versions.toLowerCase().includes(version.toLowerCase()) && !tool) return false;
        return true;
      });
      return { tool, engine, renderer, version, total: known_issues.length, known_issues };
    },

    bestPractices({ tool = '', topic = '', engine = '', renderer = '' } = {}) {
      const res = this.search({ q: topic, tool, engine, renderer, limit: 30 });
      const best_practices = res.findings.filter((f) =>
        ['architecture', 'integration', 'performance', 'documentation', 'bug_fix'].includes(f.category)
      );
      return { tool, topic, engine, renderer, total: best_practices.length, best_practices };
    },

    get(slug) {
      const f = state.findings.find((x) => x.slug === slug);
      if (!f || f.verification_status === 'rejected') return null;
      return { ...f, verifications: state.verifications.filter((v) => v.finding_slug === slug) };
    },

    submit(input) {
      if (!input?.privacy_attestation) throw new Error('privacy_attestation=true is required.');
      const title = String(input.title || '').trim();
      const problem = String(input.problem || '').trim();
      const category = String(input.category || 'compatibility').trim().toLowerCase();
      const tool_slug = String(input.tool_slug || input.tool || '').trim().toLowerCase();
      const source_mode = String(input.source_mode || 'ask_me').trim();
      if (title.length < 8) throw new Error('Title must be at least 8 characters.');
      if (problem.length < 20) throw new Error('Problem description must be at least 20 characters.');
      if (!AX_CATEGORIES.includes(category)) throw new Error('Unsupported category.');
      if (source_mode === 'automatic_diagnostic' && !AUTOMATIC_ALLOWED_CATEGORIES.has(category)) {
        throw new Error('Automatic mode permits diagnostics only.');
      }

      const violations = scrubAxPayload({
        title,
        problem,
        conditions: String(input.conditions || ''),
        attempted_solutions: String(input.attempted_solutions || ''),
        solution: String(input.solution || ''),
        reproduction_steps: String(input.reproduction_steps || ''),
      });
      if (violations.length) throw new Error(violations.join(' '));

      const fp = fingerprint(tool_slug, category, title);
      const dup = state.findings.find((f) => f.fingerprint === fp);
      if (dup) return { duplicate: true, finding: dup };

      let slug = slugify(tool_slug ? `${tool_slug}-${title}` : title);
      let n = 2;
      while (state.findings.some((f) => f.slug === slug)) {
        slug = `${slug.slice(0, 88)}-${n++}`;
      }
      const now = new Date().toISOString();
      const finding = {
        slug,
        tool_slug,
        category,
        title,
        problem,
        affected_versions: String(input.affected_versions || ''),
        conditions: String(input.conditions || ''),
        attempted_solutions: String(input.attempted_solutions || ''),
        solution: String(input.solution || ''),
        reproduction_steps: String(input.reproduction_steps || ''),
        benchmarks: input.benchmarks || null,
        verification_status: 'pending',
        verification_count: 0,
        source_mode,
        attribution_name: String(input.attribution_name || ''),
        attribution_url: String(input.attribution_url || ''),
        license: String(input.license || 'MIT'),
        upstream_url: String(input.upstream_url || ''),
        engine: String(input.engine || ''),
        renderer: String(input.renderer || ''),
        fingerprint: fp,
        last_reproduced_at: null,
        created_at: now,
        updated_at: now,
      };
      state.findings.unshift(finding);
      persist();
      return { duplicate: false, finding };
    },

    verify(slug, input) {
      const f = state.findings.find((x) => x.slug === slug);
      if (!f) throw new Error('AX finding not found.');
      const notes = String(input?.notes || '').trim();
      const violations = scrubAxPayload({ notes, verifier_name: String(input?.verifier_name || '') });
      if (violations.length) throw new Error(violations.join(' '));

      const now = new Date().toISOString();
      const reproduced = input?.reproduced !== false;
      state.verifications.unshift({
        finding_slug: slug,
        verifier_name: String(input?.verifier_name || 'anonymous'),
        verifier_type: String(input?.verifier_type || 'agent'),
        reproduced,
        environment: input?.environment || null,
        benchmark: input?.benchmark || null,
        notes,
        created_at: now,
      });
      if (reproduced) {
        f.verification_count += 1;
        f.last_reproduced_at = now;
        f.updated_at = now;
      }
      persist();
      return { recorded: true, finding: this.get(slug) };
    },

    moderate(slug, status, notes = '') {
      const f = state.findings.find((x) => x.slug === slug);
      if (!f) throw new Error('AX finding not found.');
      f.verification_status = status;
      f.moderator_notes = notes;
      f.updated_at = new Date().toISOString();
      if (status === 'verified') f.last_reproduced_at = f.updated_at;
      persist();
      return f;
    },
  };
}

export function createAxHttpServer({ dataFile = null, adminToken = '' } = {}) {
  const store = createAxStore(dataFile);
  const send = (res, status, data) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end(JSON.stringify(data));
  };
  const readBody = (req) =>
    new Promise((resolve, reject) => {
      let buf = '';
      req.on('data', (c) => {
        buf += c;
        if (buf.length > 262144) reject(new Error('Payload too large'));
      });
      req.on('end', () => {
        try {
          resolve(buf ? JSON.parse(buf) : {});
        } catch {
          reject(new Error('Invalid JSON body'));
        }
      });
      req.on('error', reject);
    });

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') return send(res, 204, {});
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname.replace(/\/+$/, '');
    try {
      if (req.method === 'GET' && p === '/api/v1/ax/knowledge') {
        return send(res, 200, store.search(Object.fromEntries(u.searchParams.entries())));
      }
      if (req.method === 'GET' && p === '/api/v1/ax/known-issues') {
        return send(res, 200, store.knownIssues(Object.fromEntries(u.searchParams.entries())));
      }
      if (req.method === 'GET' && p === '/api/v1/ax/best-practices') {
        return send(res, 200, store.bestPractices(Object.fromEntries(u.searchParams.entries())));
      }
      if (req.method === 'POST' && p === '/api/v1/ax/findings') {
        const out = store.submit(await readBody(req));
        return send(res, out.duplicate ? 200 : 201, out);
      }
      if (req.method === 'POST' && p === '/api/v1/ax/benchmarks') {
        const body = await readBody(req);
        if (body.finding_slug) {
          return send(res, 201, store.verify(body.finding_slug, { ...body, reproduced: true }));
        }
        return send(res, 201, store.submit({ ...body, category: 'performance', benchmarks: body.benchmark || body.benchmarks }));
      }
      const verifyMatch = p.match(/^\/api\/v1\/ax\/findings\/([a-z0-9][a-z0-9-]*)\/verify$/);
      if (req.method === 'POST' && verifyMatch) {
        return send(res, 201, store.verify(verifyMatch[1], await readBody(req)));
      }
      const getMatch = p.match(/^\/api\/v1\/ax\/findings\/([a-z0-9][a-z0-9-]*)$/);
      if (req.method === 'GET' && getMatch) {
        const item = store.get(getMatch[1]);
        return item ? send(res, 200, item) : send(res, 404, { error: 'AX finding not found.' });
      }
      if (req.method === 'POST' && p === '/api/v1/ax/admin/moderate') {
        const auth = req.headers.authorization || '';
        if (!adminToken || auth !== `Bearer ${adminToken}`) {
          return send(res, 403, { error: 'Invalid admin token.' });
        }
        const body = await readBody(req);
        return send(res, 200, { finding: store.moderate(body.slug, body.status, body.notes) });
      }
      return send(res, 404, { error: 'Not found.' });
    } catch (err) {
      const code = String(err.message).includes('not found') ? 404 : 422;
      return send(res, code, { error: err.message });
    }
  });

  return { server, store };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.AX_PORT || 8787);
  const host = process.env.AX_HOST || '127.0.0.1';
  const dataFile = process.env.AX_DATA_FILE || path.resolve('./ax-knowledge.json');
  const adminToken = process.env.AX_ADMIN_TOKEN || '';
  const { server } = createAxHttpServer({ dataFile, adminToken });
  server.listen(port, host, () => {
    process.stdout.write(`Directed AX self-hosted server listening at http://${host}:${port}/api/v1/ax/\n`);
  });
}
