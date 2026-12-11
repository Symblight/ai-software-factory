'use strict';
// F3 — hard-gate approvals (specs/PRODUCT.md → F3.1–F3.7).
// Every test runs the runtime as a subprocess in a temp project (helpers.cjs); the journal
// (specs/journal.jsonl) is the observed result, the guard's answer the observed effect.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { makeProject, loadEvent, runHook, runFactory, readJournal } = require('./helpers.cjs');

// --- Fixtures ---

const PRODUCT = ['# PRODUCT', '', '> type: app · size: standard', '', '## Features', '', '### F1 Greeting', '',
  '- F1.1 WHEN the user runs the program THE SYSTEM SHALL print `hello`.', ''].join('\n');

const DEPLOY_CMD = 'sh deploy.sh';
const AGENTS = ['# AGENTS.md', '', '## Stack & commands', '', '- Test: `node --test tests/`', '- Deploy: `' + DEPLOY_CMD + '`', ''].join('\n');

/** The tech-overview model: the six gate facts (F3.3) + everything else. */
function baseModel() {
  return {
    summary: 'One small service.',
    runtime: 'Node.js 20',
    storage: 'SQLite file',
    packages: [{ name: 'express', version: '4.19', why: 'http server' }, { name: 'better-sqlite3', version: '11', why: 'storage' }],
    components: [{ name: 'api', does: 'serves the routes' }, { name: 'store', does: 'reads and writes rows' }],
    apis: [{ name: 'Stripe', use: 'payments' }],
    deploy: 'fly.io',
    interfaces: ['`GET /hello` → 200 `hello`'],
    build: ['1. api', '2. store'],
    decisions: ['SQLite over Postgres: one file'],
    extra: [],
  };
}

function render(m) {
  return ['# Tech overview', '', '## Summary', '', '- ' + m.summary, '',
    '## Context', '', '- Runtime: ' + m.runtime + ' · Storage: ' + m.storage, '',
    '## Dependencies', '', '| Package | Version | Why |', '|---|---|---|',
    ...m.packages.map((p) => '| ' + p.name + ' | ' + p.version + ' | ' + p.why + ' |'), '',
    '## Components', '', '| Component | Responsibility |', '|---|---|',
    ...m.components.map((c) => '| ' + c.name + ' | ' + c.does + ' |'), '',
    '## External APIs', '', '| API | Use |', '|---|---|',
    ...m.apis.map((a) => '| ' + a.name + ' | ' + a.use + ' |'), '',
    '## Interfaces', '', ...m.interfaces.map((l) => '- ' + l), '',
    '## Run & deploy', '', '- Deploy target: ' + m.deploy + ' · cost 0', '',
    '## Build order', '', ...m.build, '',
    '## Decisions', '', ...m.decisions.map((l) => '- ' + l), '',
    ...m.extra.flatMap((s) => ['## ' + s.heading, '', '- ' + s.text, '']),
  ].join('\n');
}

/** A project where all three hard gates are open and only the approvals are missing. */
function project(overrides = {}) {
  return makeProject({
    stage: 'verified',
    statuses: { 'PRODUCT.md': 'confirmed', 'tech-overview.md': 'confirmed', 'verify.md': 'confirmed' },
    files: { 'specs/PRODUCT.md': PRODUCT, 'specs/tech-overview.md': render(baseModel()), 'AGENTS.md': AGENTS },
    git: true,
    ...overrides,
  });
}

const writeFile = (dir, rel, text) => fs.writeFileSync(path.join(dir, rel), text);
const sha256hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function git(dir, args) {
  const r = spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('git ' + args.join(' ') + ': ' + r.stderr);
  return r.stdout.trim();
}
const head = (dir) => git(dir, ['rev-parse', 'HEAD']);
const commit = (dir, msg) => git(dir, ['commit', '-q', '--allow-empty', '-m', msg]);

// --- Events (payloads: tests/fixtures/events/) ---

const typed = (dir, command, args = '') => loadEvent('user_prompt_expansion',
  { cwd: dir, command_name: command, command_args: args, prompt: '/' + command + (args ? ' ' + args : '') });
const skillCall = (dir, skill, args) => loadEvent('pre_tool_use_skill', { cwd: dir, tool_input: args ? { skill, args } : { skill } });
const bashCall = (dir, command) => loadEvent('pre_tool_use_bash', { cwd: dir, tool_input: { command, description: 'run' } });

/** An answered AskUserQuestion: `answer` = index of the chosen option; `inResponse: false` = the
 * answer stands only in the agent-written tool_input. */
function answered(dir, header, answer, { inResponse = true } = {}) {
  const question = 'Approve ' + header + '?';
  const questions = [{ question, header,
    options: [{ label: 'Approve', description: 'as shown' }, { label: 'Change', description: 'say what' }], multiSelect: false }];
  const answers = { [question]: questions[0].options[answer].label };
  return loadEvent('post_tool_use_ask_user_question', {
    cwd: dir,
    tool_input: { questions, answers },
    tool_response: inResponse ? { questions, answers } : { questions },
  });
}

const approveTyped = (dir, gate) => runHook('guard', typed(dir, 'approve', gate));
const approvals = (dir) => readJournal(dir).filter((l) => l.event === 'approval');
const lastApproval = (dir, gate) => approvals(dir).filter((l) => l.gate === gate).pop();

/** The block reason of a hook result, or null when the hook let the event through. */
function blockReason(r) {
  if (r.status === 2) return r.stderr || 'exit 2';
  const j = r.json;
  if (j && j.decision === 'block') return String(j.reason);
  const h = j && j.hookSpecificOutput;
  if (h && h.permissionDecision === 'deny') return String(h.permissionDecisionReason);
  return null;
}
function assertAllowed(r, what) {
  assert.strictEqual(r.status, 0, what + ': exit 0, stderr ' + JSON.stringify(r.stderr));
  assert.strictEqual(r.stdout.trim(), '', what + ': allowed = no output');
}
function assertBlocked(r, re, what) {
  const reason = blockReason(r);
  assert.ok(reason !== null, what + ': blocked, got status ' + r.status + ' stdout ' + JSON.stringify(r.stdout));
  assert.match(reason, re, what + ': the block names its cause');
  return reason;
}
const message = (r) => (r.json && r.json.hookSpecificOutput && r.json.hookSpecificOutput.additionalContext) || '';

const NO_APPROVAL = /approval of gate|no approval/;
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

// --- Tests ---

test('F3.1 an approved hard gate is recorded with gate, UTC time and bound state by a hook, never by the agent', () => {
  const dir = project();
  const before = Date.now();
  const r = approveTyped(dir, 'product');
  const after = Date.now();
  assert.strictEqual(r.status, 0);
  assert.strictEqual(blockReason(r), null, 'the typed /approve is not blocked');
  const lines = approvals(dir);
  assert.strictEqual(lines.length, 1, 'one approval line');
  const line = lines[0];
  assert.strictEqual(line.gate, 'product');
  assert.match(line.ts, TS_RE, 'ts is UTC ISO 8601 (…Z)');
  const ts = Date.parse(line.ts);
  assert.ok(ts >= before - 2000 && ts <= after + 2000, 'ts is the time of the approval, got ' + line.ts);
  assert.ok(typeof line.bound === 'string' && line.bound.length > 0, 'bound state recorded');

  // never through the agent: an agent-invoked `approve` skill is denied and records nothing
  for (const args of [undefined, 'stack']) {
    const denied = runHook('guard', skillCall(dir, 'approve', args));
    assert.strictEqual(denied.status, 0);
    assert.strictEqual(denied.json && denied.json.hookSpecificOutput.permissionDecision, 'deny', 'agent approve is denied');
  }
  // … and an answer that stands only in the agent-written tool_input (no user selection) records nothing
  runHook('note', answered(dir, 'gate:stack', 0, { inResponse: false }));
  assert.deepStrictEqual(approvals(dir).map((l) => l.gate), ['product'], 'the agent recorded nothing');
});

test('F3.2 the approval is recorded from the user\'s answer to the gate question, otherwise from a typed /approve <gate>', () => {
  const dir = project();
  // the answer path: header gate:<name>, the first option approves
  runHook('note', answered(dir, 'gate:product', 1));
  assert.deepStrictEqual(approvals(dir), [], 'the second option (change) approves nothing');
  runHook('note', answered(dir, 'Product', 0));
  assert.deepStrictEqual(approvals(dir), [], 'a question that is not a gate question approves nothing');
  const r = runHook('note', answered(dir, 'gate:product', 0));
  assert.strictEqual(r.status, 0);
  assert.deepStrictEqual(approvals(dir).map((l) => l.gate), ['product'], 'first option of gate:product → approval');
  runHook('note', answered(dir, 'gate:deploy', 0));
  assert.deepStrictEqual(approvals(dir).map((l) => l.gate), ['product', 'deploy']);
  // the typed path
  const t = approveTyped(dir, 'stack');
  assert.strictEqual(t.status, 0);
  assert.deepStrictEqual(approvals(dir).map((l) => l.gate), ['product', 'deploy', 'stack'], 'typed /approve stack → approval');
  for (const line of approvals(dir)) {
    assert.match(line.ts, TS_RE);
    assert.ok(typeof line.bound === 'string' && line.bound, line.gate + ' has a bound');
  }
});

test('F3.3 bound: product = the PRODUCT.md requirements, deploy = the git commit, stack = the six tech-overview gate facts', () => {
  const dir = project();
  // product → the requirements of PRODUCT.md, not the file
  const productBound = (text) => {
    writeFile(dir, 'specs/PRODUCT.md', text);
    approveTyped(dir, 'product');
    return lastApproval(dir, 'product').bound;
  };
  const productBase = productBound(PRODUCT);
  assert.match(productBase, /^sha256:[0-9a-f]{64}$/, 'a sha256');
  assert.notStrictEqual(productBase.replace(/^sha256:/, ''), sha256hex(Buffer.from(PRODUCT)), 'not the whole file');
  const cosmetic = {
    'version line': PRODUCT.replace('# PRODUCT', '# PRODUCT\n\n_v2 · 2026-12-11_'),
    'feature heading': PRODUCT.replace('### F1 Greeting', '### F1 Hello'),
    'user story': PRODUCT.replace('### F1 Greeting\n', '### F1 Greeting\n\nAs a user, I want a greeting.\n'),
    'spacing of a criterion': PRODUCT.replace('THE SYSTEM SHALL print', 'THE SYSTEM  SHALL   print'),
    'main scenario': PRODUCT + '\n## Main scenario\n\n1. Run it.\n',
  };
  for (const [what, text] of Object.entries(cosmetic)) assert.strictEqual(productBound(text), productBase, what + ' keeps the bound');
  const requirement = {
    'a new criterion': PRODUCT + '- F1.2 WHEN asked twice THE SYSTEM SHALL print `hello` twice.\n',
    'a changed criterion': PRODUCT.replace('print `hello`', 'print `hi`'),
    'size': PRODUCT.replace('size: standard', 'size: small'),
    'type': PRODUCT.replace('type: app', 'type: agent'),
    'an eval': PRODUCT + '\n## Agent behavior\n\n- E1 ≥ 90% of 20 cases greeting → hello · judge: rule\n',
    'out of scope': PRODUCT + '\n## Out of scope\n\n- Farewells — later\n',
  };
  for (const [what, text] of Object.entries(requirement)) assert.notStrictEqual(productBound(text), productBase, what + ' changes the bound');
  writeFile(dir, 'specs/PRODUCT.md', PRODUCT);

  // deploy → the git commit
  approveTyped(dir, 'deploy');
  assert.strictEqual(lastApproval(dir, 'deploy').bound, head(dir));
  commit(dir, 'second');
  approveTyped(dir, 'deploy');
  assert.strictEqual(lastApproval(dir, 'deploy').bound, head(dir), 'bound follows HEAD');

  // stack → the gate facts, not the file
  const boundOf = (model) => {
    writeFile(dir, 'specs/tech-overview.md', render(model));
    const n = approvals(dir).length;
    approveTyped(dir, 'stack');
    assert.strictEqual(approvals(dir).length, n + 1, 'stack approval recorded');
    return lastApproval(dir, 'stack').bound;
  };
  const base = boundOf(baseModel());
  assert.match(base, /^(sha256:)?[0-9a-f]{64}$/, 'a sha256');
  assert.notStrictEqual(base.replace(/^sha256:/, ''), sha256hex(Buffer.from(render(baseModel()))), 'not the whole file');
  const edit = (fn) => { const m = baseModel(); fn(m); return m; };
  const facts = {
    Runtime: (m) => { m.runtime = 'Python 3.12'; },
    Storage: (m) => { m.storage = 'Postgres'; },
    'Dependencies packages': (m) => { m.packages[0].name = 'fastify'; },
    'Component names': (m) => { m.components[1].name = 'cache'; },
    'External API names': (m) => { m.apis[0].name = 'Paddle'; },
    'Deploy target': (m) => { m.deploy = 'Render'; },
  };
  const seen = new Map([[base, 'base']]);
  for (const [fact, fn] of Object.entries(facts)) {
    const bound = boundOf(edit(fn));
    assert.ok(!seen.has(bound), fact + ': a changed fact gives a new bound (same as ' + seen.get(bound) + ')');
    seen.set(bound, fact);
  }
  const outside = {
    'a Responsibility cell': (m) => { m.components[0].does = 'serves other routes'; },
    'a package version': (m) => { m.packages[0].version = '5.0'; },
    Interfaces: (m) => { m.interfaces.push('`GET /bye` → 200'); },
    'Build order': (m) => { m.build.push('3. polish'); },
    Summary: (m) => { m.summary = 'Two small services.'; },
  };
  for (const [what, fn] of Object.entries(outside)) {
    assert.strictEqual(boundOf(edit(fn)), base, what + ' is not a gate fact: the bound stays');
  }
});

test('F3.4 an approval whose bound content or commit changed afterwards counts as absent', () => {
  const dir = project();
  for (const gate of ['product', 'stack', 'deploy']) approveTyped(dir, gate);
  assert.strictEqual(approvals(dir).length, 3);
  assertAllowed(runHook('guard', typed(dir, 'tech-plan')), '/tech-plan with a valid product approval');
  assertAllowed(runHook('guard', typed(dir, 'backlog')), '/backlog with a valid stack approval');
  assertAllowed(runHook('bash', bashCall(dir, DEPLOY_CMD)), 'Deploy with a valid deploy approval');

  // product: the content of PRODUCT.md changed
  writeFile(dir, 'specs/PRODUCT.md', PRODUCT + '- F1.2 WHEN asked twice THE SYSTEM SHALL print `hello` twice.\n');
  assertBlocked(runHook('guard', typed(dir, 'tech-plan')), NO_APPROVAL, '/tech-plan after PRODUCT.md changed');
  assertBlocked(runHook('guard', skillCall(dir, 'tech-plan')), NO_APPROVAL, 'agent tech-plan after PRODUCT.md changed');

  // stack: a gate fact changed
  const m = baseModel();
  m.storage = 'Postgres';
  writeFile(dir, 'specs/tech-overview.md', render(m));
  assertBlocked(runHook('guard', typed(dir, 'backlog')), NO_APPROVAL, '/backlog after Storage changed');

  // deploy: the commit changed
  commit(dir, 'second');
  assertBlocked(runHook('bash', bashCall(dir, DEPLOY_CMD)), NO_APPROVAL, 'Deploy after a new commit');

  // nothing was recorded by the changes; a new approval of the new state is valid again
  assert.strictEqual(approvals(dir).length, 3);
  approveTyped(dir, 'product');
  assertAllowed(runHook('guard', typed(dir, 'tech-plan')), '/tech-plan after approving the changed PRODUCT.md');

  // the latest approval is the one that counts: back to the first approved content → not approved
  writeFile(dir, 'specs/PRODUCT.md', PRODUCT);
  assertBlocked(runHook('guard', typed(dir, 'tech-plan')), NO_APPROVAL,
    '/tech-plan after PRODUCT.md went back to a content approved before the latest approval');
  assert.strictEqual(approvals(dir).length, 4, 'the revert recorded nothing');
});

test('F3.4 only the latest approval of a gate counts: an earlier one matching the current content does not revive it', () => {
  const CHANGED = PRODUCT + '- F1.2 WHEN asked twice THE SYSTEM SHALL print `hello` twice.\n';

  // approve A, change to B and approve B, revert to A → the latest approval (B) does not match → not approved
  const dir = project();
  approveTyped(dir, 'product');
  writeFile(dir, 'specs/PRODUCT.md', CHANGED);
  approveTyped(dir, 'product');
  assert.strictEqual(approvals(dir).filter((l) => l.gate === 'product').length, 2);
  assertAllowed(runHook('guard', typed(dir, 'tech-plan')), '/tech-plan on the content of the latest approval');
  writeFile(dir, 'specs/PRODUCT.md', PRODUCT);
  assertBlocked(runHook('guard', typed(dir, 'tech-plan')), NO_APPROVAL, '/tech-plan on the content of an earlier approval only');
  assertBlocked(runHook('guard', skillCall(dir, 'tech-plan')), NO_APPROVAL, 'agent tech-plan on the content of an earlier approval only');
  approveTyped(dir, 'product');
  assertAllowed(runHook('guard', typed(dir, 'tech-plan')), '/tech-plan after approving that content again');

  // approve A, change to B, revert to A with no new approval → the latest approval (A) matches → still approved
  const dir2 = project();
  approveTyped(dir2, 'product');
  writeFile(dir2, 'specs/PRODUCT.md', CHANGED);
  assertBlocked(runHook('guard', typed(dir2, 'tech-plan')), NO_APPROVAL, '/tech-plan after PRODUCT.md changed');
  writeFile(dir2, 'specs/PRODUCT.md', PRODUCT);
  assertAllowed(runHook('guard', typed(dir2, 'tech-plan')), '/tech-plan after PRODUCT.md went back to the latest approved content');
  assert.strictEqual(approvals(dir2).filter((l) => l.gate === 'product').length, 1, 'nothing recorded by the edits');
});

test('F3.4 a latest approval line without a usable bound means not approved: an earlier valid one does not count', () => {
  const line = (more) => JSON.stringify({ ts: '2026-12-04T10:00:00Z', event: 'approval', stage: 'verified', gate: 'product', ...more }) + '\n';
  for (const [label, latest] of [['a number', { bound: 7 }], ['null', { bound: null }], ['a list', { bound: ['sha256:x'] }], ['no bound', {}]]) {
    const dir = project();
    approveTyped(dir, 'product');
    assertAllowed(runHook('guard', typed(dir, 'tech-plan')), '/tech-plan with a valid product approval');
    fs.appendFileSync(path.join(dir, 'specs/journal.jsonl'), line(latest));
    assertBlocked(runHook('guard', typed(dir, 'tech-plan')), NO_APPROVAL, '/tech-plan, latest approval bound: ' + label);
    assertBlocked(runHook('guard', skillCall(dir, 'tech-plan')), NO_APPROVAL, 'agent tech-plan, latest approval bound: ' + label);
    fs.appendFileSync(path.join(dir, 'specs/journal.jsonl'), line({ gate: 'stack', bound: 7 })); // another gate's line decides nothing here
    approveTyped(dir, 'product');
    assertAllowed(runHook('guard', typed(dir, 'tech-plan')), '/tech-plan after a new approval: ' + label);
  }
});

test('F3.5 /tech-plan, /tech-review, /backlog and the Deploy command are blocked without a valid approval of their gate', () => {
  const dir = project();
  const cases = [
    ['product', 'tech-plan'],
    ['stack', 'tech-review'],
    ['stack', 'backlog'],
  ];
  // nothing approved: every one is blocked — typed and agent-invoked — and each block is journaled
  const blocked = []; // [blocked stage, its gate, the reason the guard gave], in call order
  for (const [gate, stage] of cases) {
    const reason = assertBlocked(runHook('guard', typed(dir, stage)), NO_APPROVAL, '/' + stage + ' without ' + gate);
    blocked.push([stage, gate, reason]);
    const agent = runHook('guard', skillCall(dir, stage));
    assert.strictEqual(agent.json && agent.json.hookSpecificOutput.permissionDecision, 'deny', 'agent ' + stage + ' denied');
    blocked.push([stage, gate, assertBlocked(agent, NO_APPROVAL, 'agent ' + stage + ' without ' + gate)]);
  }
  const deploy = runHook('bash', bashCall(dir, DEPLOY_CMD));
  assert.strictEqual(deploy.json && deploy.json.hookSpecificOutput.permissionDecision, 'deny', 'Deploy command denied');
  blocked.push(['deploy', 'deploy', assertBlocked(deploy, NO_APPROVAL, 'Deploy without deploy approval')]);
  const longer = runHook('bash', bashCall(dir, 'cd . && ' + DEPLOY_CMD + ' --prod'));
  blocked.push(['deploy', 'deploy', assertBlocked(longer, NO_APPROVAL, 'Deploy inside a longer command')]);
  assertAllowed(runHook('bash', bashCall(dir, 'echo hello')), 'another Bash command');
  for (const [stage, gate, reason] of blocked) {
    assert.ok(reason.startsWith(stage + ' blocked: '), 'the block names its stage ' + stage + ', got ' + reason);
    assert.match(reason, new RegExp('\\bgate ' + gate + '\\b'), 'the block names its gate ' + gate + ', got ' + reason);
  }
  // one journal line per blocked attempt, none for the allowed command: the README stage and that reason (stage + gate)
  const journaled = readJournal(dir).filter((l) => l.event === 'block');
  assert.strictEqual(journaled.length, 8, 'one block line per blocked attempt, got ' + JSON.stringify(journaled));
  assert.deepStrictEqual(journaled.map((l) => [l.stage, l.reason]), blocked.map(([, , reason]) => ['verified', reason]));
  for (const l of journaled) assert.match(l.ts, TS_RE);
  assert.deepStrictEqual(approvals(dir), []);

  // an approval of another gate does not help
  approveTyped(dir, 'product');
  assertAllowed(runHook('guard', typed(dir, 'tech-plan')), '/tech-plan with product approved');
  assertBlocked(runHook('guard', typed(dir, 'tech-review')), NO_APPROVAL, '/tech-review with only product approved');
  assertBlocked(runHook('guard', typed(dir, 'backlog')), NO_APPROVAL, '/backlog with only product approved');
  assertBlocked(runHook('bash', bashCall(dir, DEPLOY_CMD)), NO_APPROVAL, 'Deploy with only product approved');

  approveTyped(dir, 'stack');
  assertAllowed(runHook('guard', typed(dir, 'tech-review')), '/tech-review with stack approved');
  assertAllowed(runHook('guard', skillCall(dir, 'backlog')), 'agent backlog with stack approved');
  assertBlocked(runHook('bash', bashCall(dir, DEPLOY_CMD)), NO_APPROVAL, 'Deploy with product + stack approved');

  approveTyped(dir, 'deploy');
  assertAllowed(runHook('bash', bashCall(dir, DEPLOY_CMD)), 'Deploy with deploy approved');
});

test('F3.5 /build is blocked without a valid stack approval, also after the tech-overview gate facts changed', () => {
  const statuses = { 'PRODUCT.md': 'confirmed', 'tech-overview.md': 'confirmed', 'tasks.md': 'confirmed', 'verify.md': 'confirmed' };
  const dir = project({ stage: 'tasked', statuses, approved: ['product'] });
  assertBlocked(runHook('guard', typed(dir, 'build')), /\bgate stack\b/, '/build without stack approval');
  assertBlocked(runHook('guard', skillCall(dir, 'build')), /\bgate stack\b/, 'agent build without stack approval');
  approveTyped(dir, 'stack');
  assertAllowed(runHook('guard', typed(dir, 'build')), '/build with product + stack approved');
  // a stack change after /backlog: a new storage in the gate facts, the approval is not renewed
  const m = baseModel();
  m.storage = 'PostgreSQL';
  writeFile(dir, 'specs/tech-overview.md', render(m));
  const reason = assertBlocked(runHook('guard', typed(dir, 'build')), /gate stack is no longer valid/, '/build after the stack facts changed');
  assert.ok(!/gate product/.test(reason), 'the product approval still holds: ' + reason);
  approveTyped(dir, 'stack');
  assertAllowed(runHook('guard', skillCall(dir, 'build')), 'agent build after the stack re-approval');
});

test('F3.5 /tech-review, /backlog, /build and /verify are blocked without a valid PRODUCT approval, also after PRODUCT.md changed', () => {
  const statuses = { 'PRODUCT.md': 'confirmed', 'tech-overview.md': 'confirmed', 'tasks.md': 'confirmed', 'verify.md': 'confirmed' };
  const dir = project({ stage: 'building', statuses });
  const stages = ['tech-review', 'backlog', 'build', 'verify'];
  for (const stage of stages) {
    assertBlocked(runHook('guard', typed(dir, stage)), /\bgate product\b/, '/' + stage + ' without product approval');
    assertBlocked(runHook('guard', skillCall(dir, stage)), /\bgate product\b/, 'agent ' + stage + ' without product approval');
  }
  approveTyped(dir, 'product');
  approveTyped(dir, 'stack');
  for (const stage of stages) assertAllowed(runHook('guard', typed(dir, stage)), '/' + stage + ' with product + stack approved');
  // the trial path: a review issue sent PRODUCT.md back to /brief; the edit is not approved yet
  writeFile(dir, 'specs/PRODUCT.md', PRODUCT + '- F1.2 IF the input is a directory THEN THE SYSTEM SHALL exit 1.\n');
  for (const stage of stages) {
    const reason = assertBlocked(runHook('guard', typed(dir, stage)), /gate product is no longer valid/, '/' + stage + ' after PRODUCT.md changed');
    assert.ok(!/gate stack/.test(reason), 'the stack approval still holds: ' + reason);
  }
  approveTyped(dir, 'product');
  for (const stage of stages) assertAllowed(runHook('guard', skillCall(dir, stage)), 'agent ' + stage + ' after re-approval');
});

test('F3.6 /approve of an unknown or not-open gate records nothing and shows the open gates', () => {
  // briefed: only the product gate is open (tech-overview not written, nothing verified)
  const dir = makeProject({ stage: 'briefed', statuses: { 'PRODUCT.md': 'confirmed' },
    files: { 'specs/PRODUCT.md': PRODUCT, 'AGENTS.md': AGENTS }, git: true });
  const openGates = (r) => {
    const m = /open gates:(.*)$/is.exec(message(r) || r.stdout);
    assert.ok(m, 'the answer shows the open gates, got ' + JSON.stringify(r.stdout));
    return m[1].split(/[^A-Za-z0-9_-]+/).filter(Boolean);
  };
  for (const gate of ['nosuch', '', 'interview', 'stack', 'deploy', 'product stack']) {
    const r = approveTyped(dir, gate);
    assert.strictEqual(r.status, 0, '/approve ' + gate);
    assert.deepStrictEqual(approvals(dir), [], '/approve ' + JSON.stringify(gate) + ' records nothing');
    assert.deepStrictEqual(openGates(r), ['product'], '/approve ' + JSON.stringify(gate) + ' shows the open gates');
  }
  // the gate-question path obeys the same rule
  const q = runHook('note', answered(dir, 'gate:deploy', 0));
  assert.deepStrictEqual(approvals(dir), [], 'an answered gate:deploy question while deploy is not open records nothing');
  assert.deepStrictEqual(openGates(q), ['product']);
  // the open gate is recorded
  approveTyped(dir, 'product');
  assert.deepStrictEqual(approvals(dir).map((l) => l.gate), ['product']);

  // every gate open → all three are shown
  const all = project();
  const r = approveTyped(all, 'nosuch');
  assert.deepStrictEqual(approvals(all), []);
  assert.deepStrictEqual(openGates(r).sort(), ['deploy', 'product', 'stack']);
});

test('F3.7 install writes the Edit deny rule for specs/journal.jsonl — a second layer beside the plugin hook (f9: F3.7)', () => {
  const RULE = 'Edit(/specs/journal.jsonl)'; // Claude Code: an Edit rule covers every file-edit tool; `/` = project root
  const settingsOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, '.claude/settings.json'), 'utf8'));
  // a project without settings
  const fresh = makeProject({ stage: 'idea' });
  const r = runFactory(['install'], { cwd: fresh });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(settingsOf(fresh).permissions.deny.includes(RULE), 'deny rule written, got ' + JSON.stringify(settingsOf(fresh).permissions));
  // a project with its own settings: its rules stay, the journal rule is added once
  const own = makeProject({ stage: 'idea',
    files: { '.claude/settings.json': JSON.stringify({ permissions: { allow: ['Bash(ls:*)'], deny: ['Read(/.env)'] } }) } });
  assert.strictEqual(runFactory(['install'], { cwd: own }).status, 0);
  assert.strictEqual(runFactory(['install'], { cwd: own }).status, 0);
  const perms = settingsOf(own).permissions;
  assert.deepStrictEqual(perms.allow, ['Bash(ls:*)']);
  assert.ok(perms.deny.includes('Read(/.env)'), 'the project\'s own deny rule stays');
  assert.strictEqual(perms.deny.filter((d) => d === RULE).length, 1, 'the journal rule is there exactly once');
});

test('F3 e2e gate answer and typed /approve through factory.sh: the stage is allowed, then voided by a change', () => {
  const dir = makeProject({ stage: 'tech-planned', statuses: { 'PRODUCT.md': 'confirmed', 'tech-overview.md': 'draft' },
    files: { 'specs/PRODUCT.md': PRODUCT, 'specs/tech-overview.md': render(baseModel()), 'AGENTS.md': AGENTS } });
  // 1. no approval: the guarded stages are blocked
  assertBlocked(runHook('guard', typed(dir, 'tech-plan')), NO_APPROVAL, '/tech-plan before the product gate');
  assertBlocked(runHook('guard', typed(dir, 'tech-review')), NO_APPROVAL, '/tech-review before the stack gate');
  // 2. the user answers the product gate question with its first option
  runHook('note', answered(dir, 'gate:product', 0));
  assertAllowed(runHook('guard', typed(dir, 'tech-plan')), '/tech-plan after the product gate answer');
  assertBlocked(runHook('guard', typed(dir, 'tech-review')), NO_APPROVAL, '/tech-review still needs the stack gate');
  // 3. the agent cannot approve the stack gate itself; the user types /approve stack
  assert.ok(blockReason(runHook('guard', skillCall(dir, 'approve', 'stack'))) !== null, 'agent-invoked approve is denied');
  assertBlocked(runHook('guard', typed(dir, 'tech-review')), NO_APPROVAL, '/tech-review after the agent tried to approve');
  const ok = approveTyped(dir, 'stack');
  assert.match(message(ok), /stack/, 'the session is told what was recorded');
  assertAllowed(runHook('guard', typed(dir, 'tech-review')), '/tech-review after /approve stack');
  assertAllowed(runHook('guard', skillCall(dir, 'tech-review')), 'agent tech-review after /approve stack');
  // 4. an edit outside the gate facts keeps the stack approval; a changed fact voids it
  const m = baseModel();
  m.interfaces.push('`GET /bye` → 200');
  writeFile(dir, 'specs/tech-overview.md', render(m));
  assertAllowed(runHook('guard', typed(dir, 'tech-review')), '/tech-review after an Interfaces edit');
  m.runtime = 'Deno 2';
  writeFile(dir, 'specs/tech-overview.md', render(m));
  assertBlocked(runHook('guard', typed(dir, 'tech-review')), NO_APPROVAL, '/tech-review after Runtime changed');
  // 5. a changed PRODUCT.md voids the product approval
  writeFile(dir, 'specs/PRODUCT.md', PRODUCT + '- F1.2 WHEN asked twice THE SYSTEM SHALL print `hello` twice.\n');
  assertBlocked(runHook('guard', typed(dir, 'tech-plan')), NO_APPROVAL, '/tech-plan after PRODUCT.md changed');
  // the journal: two approvals, written by the hooks, each with gate, UTC time and bound
  const lines = approvals(dir);
  assert.deepStrictEqual(lines.map((l) => l.gate), ['product', 'stack']);
  for (const l of lines) {
    assert.match(l.ts, TS_RE);
    assert.ok(typeof l.bound === 'string' && l.bound);
  }
  assert.ok(readJournal(dir).some((l) => l.event === 'block'), 'the blocked attempts are journaled');
  // 6. F3.7 through the plugin wrapper: the agent cannot rewrite the journal to fake an approval
  const earlier = readJournal(dir);
  const edit = runHook('guard', { ...typed(dir, 'x'), hook_event_name: 'PreToolUse', tool_name: 'Write',
    tool_input: { file_path: path.join(dir, 'specs/journal.jsonl'), content: '' } });
  assert.strictEqual(edit.status, 2, edit.stdout + edit.stderr);
  assert.deepStrictEqual(readJournal(dir).slice(0, earlier.length), earlier, 'the journal keeps every line, unchanged');
  assert.match(edit.stderr, /specs\/journal\.jsonl/);
});

// --- Property (F3.3 / F3.4): the stack approval under generated edits of tech-overview.md ---

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('F3.4 property the stack approval survives edits outside the gate facts and is voided by any gate-fact change', () => {
  const SEED = 20261204;
  const RUNS = 120;
  const rnd = mulberry32(SEED);
  const int = (n) => Math.floor(rnd() * n);
  const pick = (list) => list[int(list.length)];
  const word = () => { let s = 'w'; for (let i = 2 + int(6); i > 0; i--) s += 'abcdefghijklmnopqrstuvwxyz0123456789'[int(36)]; return s; };
  const words = () => Array.from({ length: 1 + int(4) }, word).join(' ');
  const names = (m) => [...m.packages, ...m.components, ...m.apis].map((x) => x.name);
  const fresh = (m) => { for (;;) { const w = word(); if (!names(m).includes(w)) return w; } };
  const LISTS = { packages: () => ({ version: word(), why: words() }), components: () => ({ does: words() }), apis: () => ({ use: words() }) };

  // edits outside the gate facts: the approval must stay valid
  const neutral = [
    ['summary', (m) => { m.summary = words(); }],
    ['package version', (m) => { if (m.packages.length) pick(m.packages).version = word(); }],
    ['package why', (m) => { if (m.packages.length) pick(m.packages).why = words(); }],
    ['component responsibility', (m) => { if (m.components.length) pick(m.components).does = words(); }],
    ['api use', (m) => { if (m.apis.length) pick(m.apis).use = words(); }],
    ['interfaces +', (m) => { m.interfaces.push(words()); }],
    ['build order +', (m) => { m.build.push((m.build.length + 1) + '. ' + words()); }],
    ['decisions +', (m) => { m.decisions.push(words()); }],
    ['new section', (m) => { m.extra.push({ heading: 'Notes ' + word(), text: words() }); }],
  ];
  // changes of a gate fact: the approval must be void
  const listEdit = (key) => [
    [key + ' rename', (m) => { if (m[key].length) pick(m[key]).name = fresh(m); else m[key].push({ name: fresh(m), ...LISTS[key]() }); }],
    [key + ' add', (m) => { m[key].splice(int(m[key].length + 1), 0, { name: fresh(m), ...LISTS[key]() }); }],
    [key + ' remove', (m) => { if (m[key].length) m[key].splice(int(m[key].length), 1); else m[key].push({ name: fresh(m), ...LISTS[key]() }); }],
  ];
  const fact = [
    ['runtime', (m) => { m.runtime = words() + ' ' + (1 + int(30)); }],
    ['storage', (m) => { m.storage = words(); }],
    ['deploy target', (m) => { m.deploy = word(); }],
    ...listEdit('packages'), ...listEdit('components'), ...listEdit('apis'),
  ];

  const dir = makeProject({ stage: 'tech-approved', statuses: { 'PRODUCT.md': 'confirmed', 'tech-overview.md': 'confirmed' },
    files: { 'specs/PRODUCT.md': PRODUCT, 'specs/tech-overview.md': render(baseModel()) } });
  approveTyped(dir, 'product'); // F3.5: /backlog also needs a valid PRODUCT approval
  approveTyped(dir, 'stack');
  assert.strictEqual(approvals(dir).filter((l) => l.gate === 'stack').length, 1, 'the base tech-overview is approved');
  assertAllowed(runHook('guard', typed(dir, 'backlog')), '/backlog on the approved base');

  let voided = 0;
  for (let i = 0; i < RUNS; i++) {
    const m = baseModel();
    const applied = [];
    const apply = ([name, fn]) => { fn(m); applied.push(name); };
    for (let k = int(4); k > 0; k--) apply(pick(neutral));
    const changesFact = rnd() < 0.5;
    if (changesFact) apply(pick(fact));
    for (let k = int(3); k > 0; k--) apply(pick(neutral));
    const text = render(m);
    writeFile(dir, 'specs/tech-overview.md', text);
    const reason = blockReason(runHook('guard', typed(dir, 'backlog')));
    const input = '\nfailing input — seed ' + SEED + ', run ' + i + ', edits: ' + JSON.stringify(applied) + '\n' + text;
    if (changesFact) {
      voided++;
      assert.ok(reason !== null, 'a gate fact changed but /backlog was allowed' + input);
      assert.match(reason, NO_APPROVAL, 'blocked for another cause: ' + reason + input);
    } else {
      assert.strictEqual(reason, null, 'no gate fact changed but /backlog was blocked: ' + reason + input);
    }
  }
  assert.ok(voided > 20 && voided < RUNS - 20, 'both classes are generated, voided ' + voided + ' of ' + RUNS);
  assert.strictEqual(approvals(dir).length, 2, 'no approval was recorded by the edits (product + stack from the start)');
});
