'use strict';
// F2 — the stage guard (specs/PRODUCT.md → F2.1–F2.8; specs/tech-overview.md → ## Interfaces).
// Every test runs the runtime as a subprocess (`sh factory.sh <mode>`) in a temp project (helpers.cjs).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { REPO, tempDir, makeProject, writeReadme, loadEvent, runHook, readJournal } = require('./helpers.cjs');

const blueprint = () => JSON.parse(fs.readFileSync(path.join(REPO, 'blueprint.json'), 'utf8'));

const typed = (dir, command, more) => loadEvent('user_prompt_expansion', { cwd: dir, command_name: command, prompt: '/' + command, ...more });
const skillCall = (dir, skill, more) => loadEvent('pre_tool_use_skill', { cwd: dir, tool_input: { skill }, ...more });
const bashCall = (dir, more) => loadEvent('pre_tool_use_bash', { cwd: dir, ...more });

/** Both ways a stage starts: the command typed by the user, the skill invoked by the agent. */
const PATHS = [['typed', typed], ['skill', skillCall]];

/** The block reason of a hook result, or null when the hook let the event through. */
function blockReason(r) {
  if (!r.json) return null;
  if (r.json.decision === 'block') return r.json.reason;
  const out = r.json.hookSpecificOutput;
  return out && out.permissionDecision === 'deny' ? out.permissionDecisionReason : null;
}

/** Allowed = exit 0 and nothing printed: no block, no question, no added context. */
function assertAllowed(r, label) {
  assert.deepStrictEqual([r.status, r.stdout, r.stderr], [0, '', ''], label + ': expected the stage to start');
}

/** `<stage> blocked: <failed conditions>. Allowed now: <stages>` → {stage, failed: [...], allowed: [...]}. */
function parseBlock(reason, label) {
  const m = /^(\S+) blocked: (.+)\. Allowed now: (.+)$/.exec(reason || '');
  assert.ok(m, label + ': not a block message: ' + JSON.stringify(reason));
  return { stage: m[1], failed: m[2].split('; '), allowed: m[3].split(', ') };
}

const blocksOf = (dir) => readJournal(dir).filter((l) => l.event === 'block');

test('F2.1 a typed stage command or an agent stage skill is checked against that stage\'s machine entry conditions in specs/', () => {
  // [stage command, specs/ state where a condition fails, text of that condition, specs/ state where all hold]
  const cases = [
    ['build', { stage: 'tasked' }, 'tasks.md status is — (needs confirmed)', { stage: 'tasked', statuses: { 'tasks.md': 'confirmed' } }],
    ['verify', { stage: 'building', statuses: { 'tasks.md': 'outdated' } }, 'tasks.md status is outdated (must not be outdated)',
      { stage: 'building', statuses: { 'tasks.md': 'confirmed' } }],
    ['deploy', { stage: 'building', statuses: { 'verify.md': 'confirmed' } }, 'stage is building (needs verified | deployed | operating)',
      { stage: 'verified', statuses: { 'verify.md': 'confirmed' } }],
    ['operate', { stage: 'verified' }, 'stage is verified (needs deployed | operating)', { stage: 'deployed' }],
  ];
  for (const [command, failing, condition, holding] of cases) {
    for (const [label, event] of PATHS) {
      const dir = makeProject({ ...failing, approved: ['product', 'stack'] }); // F3.5 holds: only the condition under test fails
      const blocked = parseBlock(blockReason(runHook('guard', event(dir, command))), label + ' /' + command);
      assert.strictEqual(blocked.stage, command);
      assert.deepStrictEqual(blocked.failed, [condition], label + ' /' + command);
      // only specs/ changes — the same command now starts: the check reads specs/ on every event
      writeReadme(dir, holding);
      assertAllowed(runHook('guard', event(dir, command)), label + ' /' + command + ' after the specs change');
    }
  }
  // that stage's conditions, not another's: at `idea` brief has none failing while build has one
  const dir = makeProject({ stage: 'idea' });
  assertAllowed(runHook('guard', typed(dir, 'brief')), 'typed /brief at idea');
  assert.strictEqual(parseBlock(blockReason(runHook('guard', typed(dir, 'build'))), 'typed /build at idea').stage, 'build');
});

test('F2.2 a failed entry condition blocks the stage and shows it, the failed condition and the stages allowed now', () => {
  const idea = 'deploy blocked: verify.md status is — (needs confirmed); stage is idea (needs verified | deployed | operating). '
    + 'Allowed now: discovery, brief, ticket, architecture, board, factory-upgrade';
  const building = 'deploy blocked: verify.md status is draft (needs confirmed); stage is building (needs verified | deployed | operating). '
    + 'Allowed now: discovery, brief, tech-plan, tech-review, backlog, build, verify, ticket, architecture, board, factory-upgrade';
  const states = [
    [{ stage: 'idea' }, idea],
    [{ stage: 'building', statuses: { 'tasks.md': 'confirmed', 'tech-overview.md': 'confirmed', 'verify.md': 'draft' }, approved: ['product', 'stack'] },
      building],
  ];
  for (const [state, expected] of states) {
    const dir = makeProject(state);
    const t = runHook('guard', typed(dir, 'deploy'));
    assert.strictEqual(t.status, 0, t.stderr);
    assert.deepStrictEqual(t.json, { decision: 'block', reason: expected });
    const s = runHook('guard', skillCall(dir, 'deploy'));
    assert.strictEqual(s.status, 0, s.stderr);
    assert.deepStrictEqual(s.json, {
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: expected },
    });
    // the three parts of the message: the stage, every failed condition, the stages allowed now
    const parts = parseBlock(expected, 'deploy');
    assert.strictEqual(parts.stage, 'deploy');
    assert.strictEqual(parts.failed.length, 2);
    assert.ok(!parts.allowed.includes('deploy') && !parts.allowed.includes('operate'), 'a blocked stage is not listed as allowed');
    // each stage listed as allowed does start, typed, in this very state
    for (const name of parts.allowed) assertAllowed(runHook('guard', typed(dir, name)), 'typed /' + name + ' listed as allowed');
  }
});

test('F2.3 a stage whose entry conditions all hold starts with no extra prompt', () => {
  const cases = [
    ['brief', { stage: 'idea' }], // no entry condition at all
    ['build', { stage: 'tasked', statuses: { 'tech-overview.md': 'confirmed', 'tasks.md': 'confirmed' } }],
    ['verify', { stage: 'building', statuses: { 'tech-overview.md': 'confirmed', 'tasks.md': 'confirmed' } }],
    ['deploy', { stage: 'verified', statuses: { 'verify.md': 'confirmed' } }],
    ['operate', { stage: 'operating' }],
  ];
  for (const [command, state] of cases) {
    const dir = makeProject({ ...state, approved: ['product', 'stack'] }); // F3.5: build and verify need a valid PRODUCT approval, build also a stack one
    for (const [label, event] of PATHS) {
      const r = runHook('guard', event(dir, command));
      // exit 0 with empty output: no block, no `ask` decision, no added context — nothing for the user to answer
      assertAllowed(r, label + ' /' + command);
    }
    assert.deepStrictEqual(blocksOf(dir), [], '/' + command + ': no block journaled');
  }
});

test('F2.4 a judgement condition is left to the agent and never blocks', () => {
  const failing = { predicate: 'stage_in', stages: ['operating'] }; // does not hold at `idea`
  const withRequires = (requires) => {
    const bp = blueprint();
    bp.stages.build.requires = requires;
    return makeProject({ stage: 'idea', blueprint: bp });
  };
  // control: as a machine condition it blocks
  const machine = withRequires([{ ...failing, check: 'machine' }]);
  for (const [label, event] of PATHS) {
    const reason = blockReason(runHook('guard', event(machine, 'build')));
    assert.deepStrictEqual(parseBlock(reason, label).failed, ['stage is idea (needs operating)'], label);
  }
  // the same condition marked `judgement`: the stage starts; so does one the guard could not even evaluate
  for (const requires of [[{ ...failing, check: 'judgement' }], [{ predicate: 'the agent decides', check: 'judgement' }],
    [{ predicate: 'artifact_status', artifact: 'tasks.md', in: ['confirmed'], check: 'judgement' }]]) {
    const dir = withRequires(requires);
    for (const [label, event] of PATHS) assertAllowed(runHook('guard', event(dir, 'build')), label + ' ' + JSON.stringify(requires));
    assert.deepStrictEqual(blocksOf(dir), []);
  }
  // mixed: only the machine condition is shown as failed; the judgement one is not part of the block
  const mixed = withRequires([{ ...failing, check: 'judgement' }, { predicate: 'artifact_status', artifact: 'tasks.md', in: ['confirmed'] }]);
  for (const [label, event] of PATHS) {
    const parts = parseBlock(blockReason(runHook('guard', event(mixed, 'build'))), label);
    assert.deepStrictEqual(parts.failed, ['tasks.md status is — (needs confirmed)'], label);
  }
  // a stage held back only by a judgement condition counts as allowed now
  const other = blueprint();
  other.stages.verify.requires = [{ ...failing, check: 'judgement' }];
  const dir = makeProject({ stage: 'idea', blueprint: other });
  const parts = parseBlock(blockReason(runHook('guard', typed(dir, 'deploy'))), 'typed /deploy');
  assert.ok(parts.allowed.includes('verify'), 'verify is allowed now: ' + parts.allowed.join(', '));
});

test('F2.5 a folder without specs/README.md is not checked and nothing is blocked', () => {
  const folders = [
    ['shipped blueprint', makeProject({ stage: null })],
    ['broken blueprint', makeProject({ stage: null, blueprint: '{"stages": ' })],
    ['no blueprint', makeProject({ stage: null, blueprint: false })],
    ['specs/ without README.md', makeProject({ stage: null, files: { 'specs/PRODUCT.md': '# PRODUCT\n', 'specs/tasks.md': '# Tasks\n' } })],
  ];
  for (const [label, dir] of folders) {
    const before = fs.readdirSync(dir).sort();
    for (const command of ['factory-start', 'brief', 'tech-plan', 'build', 'deploy', 'operate']) {
      for (const [how, event] of PATHS) assertAllowed(runHook('guard', event(dir, command)), label + ': ' + how + ' /' + command);
    }
    assertAllowed(runHook('bash', bashCall(dir)), label + ': Bash call');
    assertAllowed(runHook('note', loadEvent('session_start', { cwd: dir })), label + ': session start');
    // nothing checked, nothing written: no journal, no new file
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), before, label + ': the folder is untouched');
    assert.ok(!fs.existsSync(path.join(dir, 'specs', 'journal.jsonl')), label + ': no journal');
  }
  // control: the same command in the same kind of folder with a README is blocked
  assert.ok(blockReason(runHook('guard', typed(makeProject({ stage: 'idea' }), 'deploy'))));
});

const NEVER_BLOCKED = ['board', 'architecture', 'discovery', 'factory-upgrade', 'factory-remove'];

test('F2.6 /board, /architecture, /discovery, /factory-upgrade and /factory-remove are never blocked', () => {
  const allOutdated = Object.fromEntries(['PRODUCT.md', 'tech-overview.md', 'tasks.md', 'verify.md'].map((a) => [a, 'outdated']));
  const projects = [
    ['idea', makeProject({ stage: 'idea' })],
    ['building, artifacts outdated', makeProject({ stage: 'building', statuses: allOutdated })],
    ['operating', makeProject({ stage: 'operating' })],
    ['a stage the factory does not know', makeProject({ stage: 'shipped' })],
    ['broken blueprint', makeProject({ stage: 'building', blueprint: '{"stages": {' })],
    ['no blueprint', makeProject({ stage: 'building', blueprint: false })],
  ];
  for (const [label, dir] of projects) {
    for (const name of NEVER_BLOCKED) {
      for (const [how, event] of PATHS) assertAllowed(runHook('guard', event(dir, name)), label + ': ' + how + ' /' + name);
    }
    assert.deepStrictEqual(blocksOf(dir), [], label + ': no block journaled');
  }
  // control: a stage command is blocked in the broken-blueprint project
  assert.ok(blockReason(runHook('guard', typed(projects[4][1], 'build'))));
});

test('F2.6 the five commands are not blocked even when the blueprint gives them a failing entry condition', () => {
  const bp = blueprint();
  for (const name of NEVER_BLOCKED) {
    bp.stages[name] = { skill: name, gates: {}, to: [], ...bp.stages[name] }; // factory-remove has no stage of its own
    bp.stages[name].guarded = true;
    bp.stages[name].requires = [{ predicate: 'stage_in', stages: ['operating'] }];
  }
  const dir = makeProject({ stage: 'idea', blueprint: bp });
  const blocked = [];
  for (const name of NEVER_BLOCKED) {
    for (const [how, event] of PATHS) {
      const reason = blockReason(runHook('guard', event(dir, name)));
      if (reason) blocked.push(how + ' /' + name + ': ' + reason);
    }
  }
  assert.deepStrictEqual(blocked, [], 'F2.6 commands blocked by a blueprint that guards them');
});

// --- F2.7: no Node.js — factory.sh with a PATH that has sh, cat, sed, head and nothing else ---

/** A bin folder with only the tools factory.sh needs besides node. */
function binWithoutNode() {
  const bin = tempDir();
  for (const tool of ['sh', 'cat', 'sed', 'head']) {
    const found = (process.env.PATH || '').split(path.delimiter).concat(['/bin', '/usr/bin'])
      .map((d) => path.join(d, tool)).find((p) => p.startsWith('/') && fs.existsSync(p));
    assert.ok(found, tool + ' not found on PATH');
    fs.symlinkSync(fs.realpathSync(found), path.join(bin, tool));
  }
  assert.ok(!fs.existsSync(path.join(bin, 'node')));
  return bin;
}

const GUARD_OFF = /guard is off/;
const warned = (r) => Boolean(r.json && GUARD_OFF.test(String(r.json.systemMessage)));

test('F2.7 without Node.js nothing is blocked and the "guard is off" warning shows once per session', () => {
  const env = { PATH: binWithoutNode(), TMPDIR: tempDir() };
  const dir = makeProject({ stage: 'idea' });
  // control: with Node.js this command is blocked here
  assert.ok(blockReason(runHook('guard', typed(dir, 'deploy'))));

  const session = (id) => [
    runHook('guard', typed(dir, 'deploy', { session_id: id }), { env }),
    runHook('guard', skillCall(dir, 'deploy', { session_id: id }), { env }),
    runHook('bash', bashCall(dir, { session_id: id }), { env }),
    runHook('note', loadEvent('session_start', { cwd: dir, session_id: id }), { env }),
    runHook('', typed(dir, 'build', { session_id: id }), { env }),
    runHook('guard', '{"hook_event_name":"UserPromptExpansion","session_id":"' + id + '","command_name":"dep', { cwd: dir, env }),
  ];
  for (const id of ['session-one', 'session-two']) {
    const results = session(id);
    for (const r of results) {
      assert.strictEqual(r.status, 0, id + ': exit ' + r.status + ' ' + r.stderr);
      assert.strictEqual(blockReason(r), null, id + ': blocked: ' + r.stdout);
      assert.strictEqual(r.stderr, '');
    }
    // the first event of the session warns, the others print nothing
    assert.deepStrictEqual(Object.keys(results[0].json || {}), ['systemMessage'], id + ': ' + results[0].stdout);
    assert.match(results[0].json.systemMessage, GUARD_OFF);
    assert.deepStrictEqual(results.slice(1).map((r) => r.stdout), ['', '', '', '', ''], id + ': warned more than once');
    assert.ok(fs.existsSync(path.join(env.TMPDIR, 'factory-guard-off-' + id)), id + ': session marker in $TMPDIR');
  }
  assert.deepStrictEqual(blocksOf(dir).length, 1, 'only the control block (with Node.js) is journaled');
});

test('F2.7 without Node.js and without a session_id in the input the warning still shows once, not on every event', () => {
  const env = { PATH: binWithoutNode(), TMPDIR: tempDir() };
  const dir = makeProject({ stage: 'idea' });
  const noSession = (event) => { delete event.session_id; return event; };
  const results = [
    runHook('guard', noSession(typed(dir, 'deploy')), { env }),
    runHook('guard', noSession(skillCall(dir, 'deploy')), { env }),
    runHook('bash', noSession(bashCall(dir)), { env }),
  ];
  for (const r of results) {
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(blockReason(r), null, r.stdout);
  }
  assert.ok(warned(results[0]), 'the first event warns: ' + JSON.stringify(results[0].stdout));
  assert.strictEqual(results.filter(warned).length, 1, 'F2.7: expected 1 warning for 3 events of one session, got '
    + results.filter(warned).length);
});

test('F2.7 without Node.js and with an unwritable TMPDIR the guard still warns that it is off', () => {
  const env = { PATH: binWithoutNode(), TMPDIR: path.join(tempDir(), 'missing', 'tmp') }; // no marker can be written here
  const dir = makeProject({ stage: 'idea' });
  const results = [
    runHook('guard', typed(dir, 'deploy'), { env }),
    runHook('guard', skillCall(dir, 'deploy'), { env }),
  ];
  for (const r of results) {
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(blockReason(r), null, r.stdout);
  }
  assert.ok(warned(results[0]), 'F2.7: expected the "guard is off" warning on the first event, got stdout '
    + JSON.stringify(results[0].stdout));
});

// --- F2.8: unreadable hook input, internal failure ---

/** A valid JSON event whose extra field is nested deeper than the runtime reads: for the runtime, unreadable input. */
const deeplyNested = (event) => JSON.stringify(event).replace(/}$/, ',"x":' + '['.repeat(200000) + ']'.repeat(200000) + '}');

test('F2.8 unreadable input or an internal failure blocks a typed command or skill call; a Bash call is let through, warned and journaled', () => {
  const dir = makeProject({ stage: 'idea' });
  const event = JSON.stringify(typed(dir, 'brief')); // /brief has no entry condition: readable, it starts
  assertAllowed(runHook('guard', event, { cwd: dir }), 'readable /brief');
  const unreadable = [
    ['empty input', ''],
    ['truncated JSON', event.slice(0, -5)],
    ['truncated Skill call', JSON.stringify(skillCall(dir, 'brief')).slice(0, -5)],
    ['UTF-8 BOM', '﻿' + event],
    ['invalid UTF-8', Buffer.concat([Buffer.from(event.slice(0, 20)), Buffer.from([0xff, 0xfe]), Buffer.from(event.slice(20))])],
    ['not an object', '["brief"]'],
    ['raw control character', event.replace('"brief"', '"bri\u0001ef"')],
    ['nested too deep, typed', deeplyNested(typed(dir, 'brief'))],
    ['nested too deep, skill', deeplyNested(skillCall(dir, 'brief'))],
  ];
  let blocks = 0;
  for (const [label, input] of unreadable) {
    const r = runHook('guard', input, { cwd: dir });
    assert.strictEqual(r.status, 2, label + ': exit code (2 = block), stdout ' + JSON.stringify(r.stdout));
    assert.strictEqual(r.stdout, '', label);
    assert.match(r.stderr, /^factory guard error: /, label);
    blocks++;
    assert.strictEqual(blocksOf(dir).length, blocks, label + ': the block is journaled');
  }
  assert.ok(unreadable.every(([, input], i) => /unreadable hook input/.test(blocksOf(dir)[i].reason)), 'reason names the unreadable input');

  // an internal failure on readable input: the runtime's hash call (the approval check of /tech-plan) is
  // made to throw by a preloaded module — the runtime files are the real ones
  const preload = path.join(tempDir(), 'fail-hash.cjs');
  fs.writeFileSync(preload, 'const crypto = require("node:crypto");\n'
    + 'crypto.createHash = () => { throw new TypeError("simulated internal failure"); };\n');
  const failing = { NODE_OPTIONS: '--require ' + JSON.stringify(preload) };
  const gated = makeProject({ stage: 'briefed', statuses: { 'PRODUCT.md': 'confirmed' }, files: { 'specs/PRODUCT.md': true } });
  runHook('guard', typed(gated, 'approve', { command_args: 'product', prompt: '/approve product' }));
  for (const [label, make] of PATHS) {
    assertAllowed(runHook('guard', make(gated, 'tech-plan')), label + ' tech-plan, approved: it starts'); // the input is readable
    const r = runHook('guard', make(gated, 'tech-plan'), { env: failing });
    assert.strictEqual(r.status, 2, 'internal failure, ' + label + ': exit code (2 = block), stdout ' + JSON.stringify(r.stdout));
    assert.strictEqual(r.stdout, '', 'internal failure, ' + label);
    assert.match(r.stderr, /^factory guard error: TypeError: simulated internal failure\n$/, 'internal failure, ' + label);
    assert.doesNotMatch(r.stderr, /unreadable hook input/, 'internal failure, ' + label + ': the input is readable');
  }
  assert.deepStrictEqual(blocksOf(gated).map((l) => l.reason), Array(PATHS.length).fill('factory guard error: TypeError: simulated internal failure'),
    'each internal failure is journaled as a block, none as unreadable input');

  // F2.6 holds when the name is readable in the unreadable input
  for (const name of NEVER_BLOCKED) {
    assertAllowed(runHook('guard', JSON.stringify(typed(dir, name)).slice(0, -5), { cwd: dir }), 'truncated /' + name);
    assertAllowed(runHook('guard', JSON.stringify(skillCall(dir, name)).slice(0, -5), { cwd: dir }), 'truncated Skill ' + name);
    assertAllowed(runHook('guard', deeplyNested(typed(dir, name)), { cwd: dir }), 'nested too deep, /' + name);
  }
  assert.strictEqual(blocksOf(dir).length, blocks, 'no block for the four commands');

  // a Bash call: nothing blocked, a warning, one journal `error` line each
  const bash = JSON.stringify(bashCall(dir));
  const bashInputs = [['empty input', ''], ['truncated JSON', bash.slice(0, -5)], ['not an object', '7'],
    ['invalid UTF-8', Buffer.concat([Buffer.from(bash.slice(0, 20)), Buffer.from([0xc3]), Buffer.from(bash.slice(20))])],
    ['nested too deep', deeplyNested(bashCall(dir))]];
  let errors = 0;
  for (const [label, input] of bashInputs) {
    const r = runHook('bash', input, { cwd: dir });
    assert.strictEqual(r.status, 0, 'Bash, ' + label + ': ' + r.stderr);
    assert.strictEqual(blockReason(r), null, 'Bash, ' + label);
    assert.deepStrictEqual(Object.keys(r.json || {}), ['systemMessage'], 'Bash, ' + label + ': ' + r.stdout);
    assert.match(r.json.systemMessage, /^factory guard error: .* — this Bash call was not checked$/, 'Bash, ' + label);
    errors++;
    const lines = readJournal(dir).filter((l) => l.event === 'error');
    assert.strictEqual(lines.length, errors, 'Bash, ' + label + ': one journal error line');
    assert.match(lines[errors - 1].reason, /^factory guard error: /);
    assert.strictEqual(lines[errors - 1].stage, 'idea');
  }
  assert.strictEqual(blocksOf(dir).length, blocks, 'a Bash failure is never journaled as a block');
});

/** Seeded PRNG (mulberry32). */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Readable = valid UTF-8 that parses to a JSON object. */
function readable(buf) {
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf));
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  } catch (e) {
    return false;
  }
}

test('F2.8 property: any unreadable input blocks on the guard entry and never blocks a Bash call (150 generated inputs)', () => {
  const SEED = 20261204;
  const rand = prng(SEED);
  const int = (n) => Math.floor(rand() * n);
  const dir = makeProject({ stage: 'idea' });
  // /brief has no entry condition: every block below comes from the input being unreadable
  const sources = [typed(dir, 'brief'), skillCall(dir, 'brief'), bashCall(dir)].map((e) => Buffer.from(JSON.stringify(e)));
  const insert = (buf, at, bytes) => Buffer.concat([buf.subarray(0, at), Buffer.from(bytes), buf.subarray(at)]);
  const generators = [
    () => Buffer.from(Array.from({ length: int(200) }, () => int(256))), // random bytes
    () => { const b = sources[int(3)]; return b.subarray(0, int(b.length)); }, // a real event cut short
    () => { const b = sources[int(3)]; return insert(b, int(b.length + 1), [0xc0 + int(64)]); }, // invalid UTF-8
    () => { const b = sources[int(3)]; return insert(b, int(b.length + 1), [1 + int(8)]); }, // raw control character (not NUL)
    () => Buffer.from([String(int(1e6)), '"' + 'x'.repeat(int(20)) + '"', '[' + int(9) + ']', 'null', 'true'][int(5)]), // not an object
  ];
  const N = 150;
  let made = 0;
  while (made < N) {
    const input = generators[made % generators.length]();
    // `sh` drops NUL bytes from the input it passes on: judge what factory.mjs receives
    if (readable(input.filter((byte) => byte !== 0)) || NEVER_BLOCKED.some((n) => input.includes('"' + n + '"'))) continue; // not in the input class
    made++;
    const shown = 'seed ' + SEED + ', input #' + made + ' (base64): ' + input.toString('base64');
    if (made % 3 === 0) {
      const r = runHook('bash', input, { cwd: dir });
      assert.strictEqual(r.status, 0, 'Bash entry exit code — ' + shown);
      assert.ok(r.json && /this Bash call was not checked$/.test(String(r.json.systemMessage)) && blockReason(r) === null,
        'Bash entry warns and does not block, got ' + JSON.stringify(r.stdout) + ' — ' + shown);
    } else {
      const r = runHook('guard', input, { cwd: dir });
      assert.strictEqual(r.status, 2, 'guard entry exit code (2 = block), stdout ' + JSON.stringify(r.stdout) + ' — ' + shown);
      assert.match(r.stderr, /^factory guard error: /, shown);
    }
  }
  const journal = readJournal(dir);
  assert.strictEqual(journal.filter((l) => l.event === 'block').length, N - N / 3, 'every guard block journaled');
  assert.strictEqual(journal.filter((l) => l.event === 'error').length, N / 3, 'every unchecked Bash call journaled');
});

test('F2 e2e the guard follows specs/ through factory.sh: typed command and agent Skill call', () => {
  const dir = makeProject({ stage: 'tasked', statuses: { 'PRODUCT.md': 'confirmed', 'tech-overview.md': 'confirmed', 'tasks.md': 'confirmed' },
    approved: ['product', 'stack'] });
  const hook = (payload) => runHook('guard', payload); // the entry as .claude/settings.json registers it: `factory.sh guard`

  // conditions hold: /build starts both ways, with nothing printed
  assertAllowed(hook(typed(dir, 'build')), 'typed /build');
  assertAllowed(hook(skillCall(dir, 'build')), 'Skill build');

  // /deploy before a verify: blocked both ways with the stage, the failed conditions, the stages allowed now
  const reason = 'deploy blocked: verify.md status is — (needs confirmed); stage is tasked (needs verified | deployed | operating). '
    + 'Allowed now: discovery, brief, tech-plan, tech-review, backlog, build, ticket, architecture, board, factory-upgrade';
  const t = hook(typed(dir, 'deploy'));
  assert.deepStrictEqual([t.status, t.json], [0, { decision: 'block', reason }], t.stdout + t.stderr);
  const s = hook(skillCall(dir, 'deploy'));
  assert.strictEqual(s.status, 0, s.stderr);
  assert.deepStrictEqual(s.json.hookSpecificOutput, { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason });

  // never blocked, whatever the state
  assertAllowed(hook(typed(dir, 'board')), 'typed /board');
  assertAllowed(hook(skillCall(dir, 'architecture')), 'Skill architecture');

  // an unreadable event fails closed
  assert.strictEqual(runHook('guard', '{"hook_event_name":"UserPromptExpansion","command_name":"deploy"', { cwd: dir }).status, 2);

  // specs move on (verify passed): the same command and the same skill call start
  writeReadme(dir, { stage: 'verified', statuses: { 'tech-overview.md': 'confirmed', 'tasks.md': 'confirmed', 'verify.md': 'confirmed' } });
  assertAllowed(hook(typed(dir, 'deploy')), 'typed /deploy after verify');
  assertAllowed(hook(skillCall(dir, 'deploy')), 'Skill deploy after verify');
  // and /operate, which needs a deployed project, is still blocked
  assert.match(blockReason(hook(typed(dir, 'operate'))), /^operate blocked: stage is verified /);

  const blocks = blocksOf(dir);
  assert.deepStrictEqual(blocks.map((l) => [l.stage, l.reason.split(':')[0]]), [
    ['tasked', 'deploy blocked'], ['tasked', 'deploy blocked'], ['tasked', 'factory guard error'], ['verified', 'operate blocked'],
  ]);

  // no specs/README.md: the same entry checks nothing
  const plain = makeProject({ stage: null });
  assertAllowed(hook(typed(plain, 'deploy')), 'typed /deploy outside a project');
});

test('F2.9 inside a project (specs/README.md exists) a block message never lists factory-start as allowed now', () => {
  for (const stage of ['idea', 'building', 'operating']) {
    const dir = makeProject({ stage });
    const parts = parseBlock(blockReason(runHook('guard', typed(dir, 'deploy'))), 'deploy at ' + stage);
    assert.ok(!parts.allowed.includes('factory-start'), stage + ': ' + parts.allowed.join(', '));
    assert.ok(parts.allowed.includes('factory-upgrade'), stage + ': factory-upgrade stays allowed inside a project');
  }
});

test('F2.10 /verify is blocked unless the stage is building, verified, deployed or operating', () => {
  const statuses = { 'tech-overview.md': 'confirmed', 'tasks.md': 'confirmed', 'PRODUCT.md': 'confirmed' };
  for (const stage of ['idea', 'briefed', 'tech-planned', 'tech-approved', 'tasked']) {
    const dir = makeProject({ stage, statuses, approved: ['product', 'stack'] });
    for (const [label, event] of PATHS) {
      const parts = parseBlock(blockReason(runHook('guard', event(dir, 'verify'))), label + ' /verify at ' + stage);
      assert.deepStrictEqual(parts.failed, ['stage is ' + stage + ' (needs building | verified | deployed | operating)']);
    }
  }
  for (const stage of ['building', 'verified', 'deployed', 'operating']) {
    const dir = makeProject({ stage, statuses, approved: ['product', 'stack'] });
    for (const [label, event] of PATHS) assertAllowed(runHook('guard', event(dir, 'verify')), label + ' /verify at ' + stage);
  }
});
