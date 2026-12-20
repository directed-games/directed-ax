import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAxHttpServer } from '../src/ax-server.mjs';
import { handleJsonRpc, TOOLS } from '../src/mcp-server.mjs';

test('End-to-end: MCP client <-> self-hosted AX server (draft -> consent -> submit -> verify -> moderate -> lookup)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'directed-ax-e2e-'));
  const dataFile = path.join(tmpDir, 'ax-store.json');
  const axDir = path.join(tmpDir, 'client-ax');
  const adminToken = 'test-admin-secret-999';
  const { server } = createAxHttpServer({ dataFile, adminToken });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    assert.equal(TOOLS.length, 12);

    // 1. Stage local draft (mode is disabled by default -> zero network submission).
    const staged = await handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'prepare_contribution',
          arguments: {
            tool_slug: 'directed-ocean',
            category: 'compatibility',
            title: 'Three.js r187 WebGPU foam uniform padding fix',
            problem: 'Unaligned foam uniform struct triggers WebGPU pipeline validation error in strict Chrome builds.',
            affected_versions: 'directed-ocean main, Three.js 0.187.0',
            conditions: 'WebGPU backend on strict Dawn validation',
            attempted_solutions: 'Using bare vec3 fields without padding failed validation.',
            solution: 'Pad vec3 uniform fields to 16-byte vec4 alignment.',
            reproduction_steps: 'Open index.html on Chrome WebGPU and inspect console.',
            engine: 'threejs',
            renderer: 'webgpu',
          },
        },
      },
      { baseUrl, axDir }
    );
    assert.equal(staged.result.isError, false);
    assert.equal(staged.result.structuredContent.sent_over_network, false);
    const draftId = staged.result.structuredContent.draft_id;

    // 2. Submission blocked while disabled.
    const blocked = await handleJsonRpc(
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'submit_finding', arguments: { draft_id: draftId, approved_by_user: true } } },
      { baseUrl, axDir }
    );
    assert.equal(blocked.result.isError, true);

    // 3. Opt in to ask_me mode and submit with explicit approval.
    fs.mkdirSync(axDir, { recursive: true });
    fs.writeFileSync(path.join(axDir, 'config.json'), JSON.stringify({ mode: 'ask_me', attribution_name: 'Dev One' }));

    const submitted = await handleJsonRpc(
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'submit_finding', arguments: { draft_id: draftId, approved_by_user: true } } },
      { baseUrl, axDir }
    );
    assert.equal(submitted.result.isError, false);
    const slug = submitted.result.structuredContent.finding.slug;
    assert.equal(submitted.result.structuredContent.finding.verification_status, 'pending');

    // 4. Pending finding is NOT returned in verified known_issues yet.
    const before = await handleJsonRpc(
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'check_known_issues', arguments: { tool: 'directed-ocean' } } },
      { baseUrl, axDir }
    );
    assert.equal(before.result.structuredContent.total, 0);

    // 5. Independent reproduction via verify_solution.
    const verified = await handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'verify_solution',
          arguments: { slug, reproduced: true, approved_by_user: true, verifier_name: 'hank-ci', verifier_type: 'hank_ci', notes: 'Confirmed fix.' },
        },
      },
      { baseUrl, axDir }
    );
    assert.equal(verified.result.isError, false);
    assert.equal(verified.result.structuredContent.finding.verification_count, 1);

    // 6. Maintainer approves finding -> now returned by check_known_issues & search_knowledge.
    const modResp = await fetch(`${baseUrl}/api/v1/ax/admin/moderate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ slug, status: 'verified', notes: 'Approved for public registry.' }),
    });
    assert.equal(modResp.status, 200);

    const after = await handleJsonRpc(
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'check_known_issues', arguments: { tool: 'directed-ocean' } } },
      { baseUrl, axDir }
    );
    assert.equal(after.result.structuredContent.total, 1);
    assert.equal(after.result.structuredContent.known_issues[0].slug, slug);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
