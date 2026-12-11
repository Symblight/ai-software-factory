'use strict';
// F4 — journal and flow metrics (specs/PRODUCT.md → F4.1–F4.5, F4.12–F4.14).
// The runtime runs as a subprocess in temp projects (helpers.cjs): hook events through factory.sh write
// specs/journal.jsonl, `factory.mjs board` prints the flow metrics that /board shows under `### Flow`.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { REPO, STAGES, makeProject, writeReadme, loadEvent, runHook, runFactory, readJournal, repoPath, runtimeBound } = require('./helpers.cjs');

const JOURNAL = 'specs/journal.jsonl';
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/; // UTC ISO 8601, seconds

const typed = (dir, command, args = '') => loadEvent('user_prompt_expansion',
  { cwd: dir, command_name: command, command_args: args, prompt: ('/' + command + ' ' + args).trim() });
const skillCall = (dir, skill) => loadEvent('pre_tool_use_skill', { cwd: dir, tool_input: { skill } });
const note = (dir, name) => runHook('note', loadEvent(name, { cwd: dir }));

/** UTC ISO 8601 (seconds) of epoch milliseconds — the journal's `ts` format. */
const iso = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';
const seconds = (ts) => Date.parse(ts) / 1000;

function gitHead(dir) {
  const r = spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  return r.stdout.trim();
}

function writeJournal(dir, lines) {
  fs.writeFileSync(path.join(dir, JOURNAL), lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l)) + '\n').join(''));
}

/** Reference: how the board prints a time span — whole minutes, the two largest units. */
function spent(sec) {
  const total = Math.floor(sec / 60);
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  if (d) return d + 'd ' + h + 'h';
  if (h) return h + 'h ' + m + 'm';
  return m ? m + 'm' : '<1m';
}

/** `factory.mjs board` output → {stage: the `Stage:` line, now: the row marked `(now)`, rows: {name: {time, entries, blocked, off}}}. */
function parseBoard(stdout) {
  const out = { stage: null, now: null, rows: {} };
  const lines = stdout.split('\n');
  const first = /^Stage: (.+)$/.exec(lines[0]);
  if (first) out.stage = first[1];
  const table = lines.filter((l) => l.startsWith('|'));
  if (table.length) {
    assert.deepStrictEqual(table[0].split('|').slice(1, -1).map((c) => c.trim()),
      ['Stage', 'Time spent', 'Entries', 'Blocked', 'Off-blueprint'], 'the table names the four metrics per stage');
  }
  for (const l of table.slice(2)) {
    const [name, time, entries, blocked, off] = l.split('|').slice(1, -1).map((c) => c.trim());
    const stage = name.replace(/ \(now\)$/, '');
    if (stage !== name) out.now = stage;
    assert.ok(!(stage in out.rows), 'one row per stage, got two of ' + stage);
    out.rows[stage] = { time, entries: Number(entries), blocked: Number(blocked), off: Number(off) };
  }
  return out;
}

function board(dir) {
  const r = runFactory(['board'], { cwd: dir });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  return r;
}

test('F4.1 a README stage change appends a journal line with UTC time, from, to and the commit', () => {
  const dir = makeProject({ stage: 'idea', git: true });
  const head = gitHead(dir);

  // the first event only starts the journal at the current stage
  assert.strictEqual(note(dir, 'session_start').status, 0);
  let journal = readJournal(dir);
  assert.strictEqual(journal.length, 1);
  assert.deepStrictEqual([journal[0].event, journal[0].from, journal[0].to, journal[0].sha], ['transition', null, 'idea', head]);

  // the stage changes: exactly one more line
  const before = Math.floor(Date.now() / 1000);
  writeReadme(dir, { stage: 'briefed' });
  assert.strictEqual(note(dir, 'stop').status, 0);
  const after = Math.ceil(Date.now() / 1000);
  journal = readJournal(dir);
  assert.strictEqual(journal.length, 2, JSON.stringify(journal));
  const line = journal[1];
  assert.match(line.ts, TS_RE, 'UTC ISO 8601 time');
  assert.ok(seconds(line.ts) >= before && seconds(line.ts) <= after, line.ts + ' is the time of the event, in UTC');
  assert.deepStrictEqual({ event: line.event, from: line.from, to: line.to, sha: line.sha },
    { event: 'transition', from: 'idea', to: 'briefed', sha: head });

  // no stage change → no line, whatever the event
  note(dir, 'stop');
  runHook('guard', skillCall(dir, 'board'));
  assert.strictEqual(readJournal(dir).length, 2);

  // lines are appended, never rewritten: the earlier ones stay byte for byte
  const text = fs.readFileSync(path.join(dir, JOURNAL), 'utf8');
  writeReadme(dir, { stage: 'tech-planned' });
  note(dir, 'session_start');
  const grown = fs.readFileSync(path.join(dir, JOURNAL), 'utf8');
  assert.ok(grown.startsWith(text) && grown.length > text.length);
  const last = readJournal(dir)[2];
  assert.deepStrictEqual([last.from, last.to, last.sha], ['briefed', 'tech-planned', head]);
});

test('F4.2 a blocked stage and a recorded approval each append a journal line', () => {
  const product = '# PRODUCT\n\nsize: small\n\n- F1.1 WHEN x THE SYSTEM SHALL y.\n';
  const dir = makeProject({ stage: 'idea', statuses: { 'PRODUCT.md': 'draft' }, files: { 'specs/PRODUCT.md': product } });
  note(dir, 'session_start');
  assert.deepStrictEqual(readJournal(dir).map((l) => l.event), ['transition']);

  // a typed stage command the guard blocks
  const blocked = runHook('guard', typed(dir, 'deploy'));
  assert.strictEqual(blocked.json.decision, 'block', blocked.stdout + blocked.stderr);
  assert.ok(blocked.json.reason.startsWith('deploy blocked: '), blocked.json.reason);
  let journal = readJournal(dir);
  assert.strictEqual(journal.length, 2);
  assert.match(journal[1].ts, TS_RE);
  assert.deepStrictEqual({ event: journal[1].event, stage: journal[1].stage, reason: journal[1].reason },
    { event: 'block', stage: 'idea', reason: blocked.json.reason });

  // an agent Skill call the guard denies
  const denied = runHook('guard', skillCall(dir, 'operate'));
  assert.strictEqual(denied.json.hookSpecificOutput.permissionDecision, 'deny', denied.stdout + denied.stderr);
  journal = readJournal(dir);
  assert.strictEqual(journal.length, 3);
  assert.deepStrictEqual([journal[2].event, journal[2].stage, journal[2].reason],
    ['block', 'idea', denied.json.hookSpecificOutput.permissionDecisionReason]);

  // a stage that starts is not journaled as a block
  const allowed = runHook('guard', typed(dir, 'brief'));
  assert.deepStrictEqual([allowed.status, allowed.stdout], [0, ''], allowed.stderr);
  assert.strictEqual(readJournal(dir).length, 3);

  // the user approves a gate
  const approved = runHook('guard', typed(dir, 'approve', 'product'));
  assert.strictEqual(approved.status, 0, approved.stderr);
  journal = readJournal(dir);
  assert.strictEqual(journal.length, 4, approved.stdout + approved.stderr);
  assert.match(journal[3].ts, TS_RE);
  assert.deepStrictEqual({ event: journal[3].event, stage: journal[3].stage, gate: journal[3].gate, bound: journal[3].bound },
    { event: 'approval', stage: 'idea', gate: 'product', bound: runtimeBound(dir, 'product') });

  // an approval that is not recorded leaves no approval line
  runHook('guard', typed(dir, 'approve', 'deploy')); // gate not open at stage idea
  assert.deepStrictEqual(readJournal(dir).map((l) => l.event), ['transition', 'block', 'block', 'approval']);
});

test('F4.3 a stage change that matches no blueprint transition is marked off-blueprint and nothing is blocked', () => {
  const dir = makeProject({ stage: 'idea' });
  note(dir, 'session_start');

  // idea → deployed: no stage's `sets` writes `deployed` from `idea`
  // probed with /operate: a stage with an entry condition (stage deployed | operating), which holds here
  writeReadme(dir, { stage: 'deployed' });
  const r = runHook('guard', typed(dir, 'operate'));
  assert.deepStrictEqual([r.status, r.stdout], [0, ''], 'the event is not blocked: ' + r.stdout + r.stderr);
  let journal = readJournal(dir);
  assert.strictEqual(journal.length, 2, JSON.stringify(journal));
  assert.match(journal[1].ts, TS_RE);
  assert.deepStrictEqual([journal[1].event, journal[1].from, journal[1].to], ['off-blueprint', 'idea', 'deployed']);
  assert.ok(!journal.some((l) => l.event === 'block'), 'no block line');

  // deployed → operating is a blueprint transition (stages.operate.sets): not marked
  writeReadme(dir, { stage: 'operating' });
  assert.strictEqual(note(dir, 'stop').status, 0);
  // operating → idea is not; a stage name the blueprint does not know is not either
  writeReadme(dir, { stage: 'idea' });
  assert.strictEqual(note(dir, 'stop').status, 0);
  writeReadme(dir, { stage: 'shipped-somewhere' });
  const agent = runHook('guard', skillCall(dir, 'brief'));
  assert.deepStrictEqual([agent.status, agent.stdout], [0, ''], agent.stderr);
  journal = readJournal(dir);
  assert.deepStrictEqual(journal.map((l) => [l.event, l.from, l.to]), [
    ['transition', null, 'idea'],
    ['off-blueprint', 'idea', 'deployed'],
    ['transition', 'deployed', 'operating'],
    ['off-blueprint', 'operating', 'idea'],
    ['off-blueprint', 'idea', 'shipped-somewhere'],
  ]);

  // stages that were allowed before the jump are retried after it: still not blocked
  const statuses = { 'tech-overview.md': 'confirmed', 'tasks.md': 'confirmed' };
  const tasked = makeProject({ stage: 'tasked', statuses, approved: ['product', 'stack'] }); // F3.5: build needs both
  note(tasked, 'session_start');
  const attempts = [['build', typed], ['tech-plan', skillCall], ['brief', typed]];
  for (const [stage, event] of attempts) {
    const before = runHook('guard', event(tasked, stage));
    assert.deepStrictEqual([before.status, before.stdout], [0, ''], stage + ' is allowed before the jump: ' + before.stdout + before.stderr);
  }
  writeReadme(tasked, { stage: 'idea', statuses }); // tasked → idea: no stage's `sets` does it
  for (const [stage, event] of attempts) {
    const after = runHook('guard', event(tasked, stage));
    assert.deepStrictEqual([after.status, after.stdout], [0, ''], stage + ' is not blocked after the jump: ' + after.stdout + after.stderr);
  }
  const flow = readJournal(tasked).filter((l) => l.event !== 'approval'); // the fixture's PRODUCT approval
  assert.deepStrictEqual(flow.map((l) => [l.event, l.from, l.to]), [
    ['transition', null, 'tasked'],
    ['off-blueprint', 'tasked', 'idea'],
  ]);
});

test('F4.4 board shows the current stage and per stage time spent, entries, blocked attempts and off-blueprint changes', () => {
  const dir = makeProject({ stage: 'verified' });
  // Hand-written journal, fixed times. Time in a stage = from its entry to the next stage change.
  writeJournal(dir, [
    { ts: '2026-01-01T00:00:00Z', event: 'transition', from: null, to: 'idea', sha: null },
    { ts: '2026-01-01T00:00:30Z', event: 'transition', from: 'idea', to: 'briefed', sha: null }, // idea 30 s
    { ts: '2026-01-01T00:10:00Z', event: 'block', stage: 'briefed', reason: 'tech-plan blocked: x. Allowed now: brief' },
    { ts: '2026-01-01T00:20:00Z', event: 'block', stage: 'briefed', reason: 'deploy blocked: x. Allowed now: brief' },
    { ts: '2026-01-01T00:30:00Z', event: 'approval', stage: 'briefed', gate: 'product', bound: 'sha256:00' },
    { ts: '2026-01-01T00:45:30Z', event: 'transition', from: 'briefed', to: 'tech-planned', sha: null }, // briefed 45 min
    { ts: '2026-01-01T01:00:00Z', event: 'error', stage: 'tech-planned', reason: 'factory guard error: x' },
    { ts: '2026-01-01T03:15:30Z', event: 'off-blueprint', from: 'tech-planned', to: 'building', sha: null }, // 2 h 30 min
    { ts: '2026-01-02T00:00:00Z', event: 'block', stage: 'building', reason: 'deploy blocked: x. Allowed now: build' },
    { ts: '2026-01-03T08:15:30Z', event: 'transition', from: 'building', to: 'tech-planned', sha: null }, // building 2 d 5 h
    { ts: '2026-01-03T09:15:30Z', event: 'off-blueprint', from: 'tech-planned', to: 'verified', sha: null }, // + 1 h → 3 h 30 min
  ]);
  const entered = seconds('2026-01-03T09:15:30Z'); // the current stage runs to now
  const nowBefore = spent(Date.now() / 1000 - entered);
  const r = board(dir);
  const nowAfter = spent(Date.now() / 1000 - entered);
  const shown = parseBoard(r.stdout);

  assert.strictEqual(r.stdout.split('\n')[0], 'Stage: verified', 'the current stage');
  assert.strictEqual(shown.now, 'verified');
  assert.deepStrictEqual(Object.keys(shown.rows), ['idea', 'briefed', 'tech-planned', 'building', 'verified']);
  assert.deepStrictEqual(shown.rows.idea, { time: '<1m', entries: 1, blocked: 0, off: 0 });
  assert.deepStrictEqual(shown.rows.briefed, { time: '45m', entries: 1, blocked: 2, off: 0 });
  assert.deepStrictEqual(shown.rows['tech-planned'], { time: '3h 30m', entries: 2, blocked: 0, off: 0 });
  assert.deepStrictEqual(shown.rows.building, { time: '2d 5h', entries: 1, blocked: 1, off: 1 });
  assert.ok([nowBefore, nowAfter].includes(shown.rows.verified.time), shown.rows.verified.time + ' ≠ ' + nowBefore);
  assert.deepStrictEqual({ ...shown.rows.verified, time: null }, { time: null, entries: 1, blocked: 0, off: 1 });

  // the board only reads: journal untouched
  assert.strictEqual(readJournal(dir).length, 11);
});

test('F4.4 property: time, entries, blocked and off-blueprint counts of 120 generated journals equal a reference computation', () => {
  const SEED = 20261204;
  let state = SEED;
  const rnd = () => { // mulberry32
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => Math.floor(rnd() * n);
  const pick = (list) => list[int(list.length)];
  const GAPS = [0, 1, 59, 60, 61, 599, 3599, 3600, 3661, 86399, 86400, 90061, 200000, 1000000];
  const LAST = [0, 1, 59, 60, 61, 119, 1439, 1440, 1441, 2879, 2880, 4000, 10081]; // minutes in the current stage
  const dir = makeProject({ stage: 'idea' });

  for (let n = 0; n < 120; n++) {
    // --- generate: stage changes with fixed times, other events in between; the last change is `minutes` ago
    const changes = 1 + int(12);
    const minutes = pick(LAST);
    const journal = [];
    let at = Date.UTC(2024, 0, 1) / 1000 + int(1000000);
    let stage = null;
    for (let i = 0; i < changes; i++) {
      const to = pick(STAGES.filter((s) => s !== stage));
      const event = stage === null ? 'transition' : pick(['transition', 'transition', 'off-blueprint']);
      if (i > 0) at += pick(GAPS);
      // 30 s of margin: the board runs within it, so the whole minutes of the current stage are known
      const ts = i === changes - 1 ? iso(Date.now() - (minutes * 60 + 30) * 1000) : iso(at * 1000);
      journal.push({ ts, event, from: stage, to, sha: null });
      stage = to;
      for (let k = int(4); k > 0; k--) {
        const other = pick(['block', 'block', 'approval', 'error', 'migrated']);
        if (other === 'block') journal.push({ ts, event: 'block', stage, reason: 'deploy blocked: x. Allowed now: brief' });
        else if (other === 'error') journal.push({ ts, event: 'error', stage, reason: 'factory guard error: x' });
        else journal.push({ ts, event: other, stage, gate: 'product', bound: 'sha256:00' });
      }
    }

    // --- reference: one pass over the lines, written here by hand
    const want = {};
    const row = (s) => (want[s] = want[s] || { sec: 0, entries: 0, blocked: 0, off: 0 });
    let current = null;
    let since = null;
    for (const l of journal) {
      if (l.event === 'block') row(l.stage).blocked += 1;
      if (l.event !== 'transition' && l.event !== 'off-blueprint') continue;
      if (current !== null) row(current).sec += seconds(l.ts) - since;
      row(l.to).entries += 1;
      if (l.event === 'off-blueprint') row(l.to).off += 1;
      current = l.to;
      since = seconds(l.ts);
    }
    row(current).sec += minutes * 60 + 30;
    const expected = {};
    for (const [s, w] of Object.entries(want)) expected[s] = { time: spent(w.sec), entries: w.entries, blocked: w.blocked, off: w.off };

    // --- run
    writeJournal(dir, journal);
    writeReadme(dir, { stage: current });
    const r = runFactory(['board'], { cwd: dir });
    const input = '\nseed ' + SEED + ', case ' + n + ', journal:\n' + journal.map((l) => JSON.stringify(l)).join('\n') + '\noutput:\n' + r.stdout;
    assert.strictEqual(r.status, 0, r.stderr + input);
    const shown = parseBoard(r.stdout);
    assert.strictEqual(shown.stage, current, 'current stage' + input);
    assert.strictEqual(shown.now, current, 'row marked (now)' + input);
    assert.deepStrictEqual(shown.rows, expected, input);
  }
});

test('F4.5 a missing journal shows `no journal`, an unreadable line is skipped, and the task board is still shown', () => {
  const tasks = '# Tasks\n\n- [x] T1 (F1.1) first\n- [~] T2 (F1.2) second\n- [ ] T3 (F1.3) third\n';
  const dir = makeProject({ stage: 'building', files: { 'specs/tasks.md': tasks } });

  // the board is read-only: after every run each file of the project dir is as it was (tasks.md, the
  // task board's only source, included) and none was added
  const snapshot = () => {
    const out = {};
    (function walk(rel) {
      for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        const child = path.join(rel, e.name);
        if (e.isDirectory()) walk(child);
        else out[child] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, child))).digest('hex');
      }
    })('');
    return out;
  };
  const show = () => {
    const before = snapshot();
    const out = board(dir);
    assert.deepStrictEqual(snapshot(), before, 'the board command writes nothing in the project dir');
    return out;
  };

  // no journal file
  let r = show();
  assert.deepStrictEqual(r.stdout.split('\n').filter(Boolean), ['Stage: building', 'no journal']);
  assert.ok(!fs.existsSync(path.join(dir, JOURNAL)), 'the board does not create the journal');

  // an empty journal, and one with nothing readable in it
  writeJournal(dir, []);
  assert.ok(show().stdout.split('\n').includes('no journal'));
  writeJournal(dir, ['{"ts": "2026-01-01T00:00:00Z", "event": "transi', 'not json at all']);
  r = show();
  assert.ok(r.stdout.split('\n').includes('no journal'), r.stdout);
  assert.ok(r.stdout.startsWith('Stage: building\n'), r.stdout);

  // unreadable lines between readable ones: skipped, the rest is counted
  writeJournal(dir, [
    { ts: '2026-01-01T00:00:00Z', event: 'transition', from: null, to: 'tasked', sha: null },
    '{"ts": "2026-01-01T00:05:00Z", "event": "block", "stage": "tasked", "reas', // cut off mid-write
    { ts: '2026-01-01T00:10:00Z', event: 'block', stage: 'tasked', reason: 'verify blocked: x. Allowed now: build' },
    'garbage \u0000 line',
    '[1, 2, 3]',
    { ts: '2026-01-01T02:05:00Z', event: 'transition', from: 'tasked', to: 'building', sha: null },
  ]);
  r = show();
  const shown = parseBoard(r.stdout);
  assert.strictEqual(shown.stage, 'building');
  assert.deepStrictEqual(Object.keys(shown.rows), ['tasked', 'building']);
  assert.deepStrictEqual(shown.rows.tasked, { time: '2h 5m', entries: 1, blocked: 1, off: 0 });
  assert.deepStrictEqual([shown.rows.building.entries, shown.rows.building.blocked, shown.rows.building.off], [1, 0, 0]);
  assert.ok(!r.stdout.split('\n').includes('no journal'), r.stdout);
  assert.strictEqual(r.stderr, '');

  // the task board (structure of the /board output template, not its wording): one fenced template
  // holds the task table and, after it, `### Flow` filled by the flow command — the metrics are an
  // addition under the table, never a replacement, so `no journal` there leaves the table in place
  const skill = fs.readFileSync(repoPath('.claude/skills/board/SKILL.md'), 'utf8');
  const templates = skill.split(/^```.*$/m).filter((_, i) => i % 2 === 1).filter((block) => /^### Flow$/m.test(block));
  assert.strictEqual(templates.length, 1, 'one output template with a `### Flow` section');
  const lines = templates[0].split('\n');
  const flow = lines.indexOf('### Flow');
  const cells = (line) => line.split('|').slice(1, -1);
  const separator = lines.findIndex((l) => /^\|(\s*:?-+:?\s*\|)+$/.test(l));
  assert.ok(separator > 0, 'the template has a table');
  assert.strictEqual(cells(lines[separator]).length, 4, 'the task table has the four board columns');
  assert.strictEqual(cells(lines[separator - 1]).length, 4, 'a header row over the four columns');
  const taskRows = lines.slice(separator + 1, flow).filter((l) => l.startsWith('|'));
  assert.ok(taskRows.length > 0 && taskRows.every((l) => /\bT\d+\b/.test(l)), 'task rows (T<n>) under the header, before `### Flow`');
  assert.ok(flow > separator, 'the flow metrics come after the task table');
  assert.ok(!lines.slice(flow + 1).some((l) => l.startsWith('|')), 'no second table: the flow section is the command output');
  const under = lines.slice(flow + 1, flow + 3).join(' ');
  assert.ok(under.includes('factory board'), '`### Flow` is filled by the flow command, got: ' + under);
  // and what that command prints holds no task of tasks.md: it cannot stand in for the task table
  assert.ok(!/\bT[123]\b|first|second|third/.test(r.stdout), r.stdout);
});

test('F4.5 a journal line nested too deep to read, or holding a non-finite number, is skipped and the board is still shown', () => {
  const dir = makeProject({ stage: 'building' });
  writeJournal(dir, [
    { ts: '2026-01-01T00:00:00Z', event: 'transition', from: null, to: 'tasked', sha: null },
    '['.repeat(200000) + ']'.repeat(200000),
    '{"ts": "2026-01-01T00:07:00Z", "event": "block", "stage": "tasked", "reason": ' + '['.repeat(200000) + ']'.repeat(200000) + '}',
    '{"ts": "2026-01-01T00:08:00Z", "event": "block", "stage": "tasked", "reason": "x", "n": NaN}',
    '{"ts": "2026-01-01T00:09:00Z", "event": "block", "stage": "tasked", "reason": "x", "n": 1e400}',
    { ts: '2026-01-01T00:10:00Z', event: 'block', stage: 'tasked', reason: 'verify blocked: x. Allowed now: build' },
    { ts: '2026-01-01T02:05:00Z', event: 'transition', from: 'tasked', to: 'building', sha: null },
  ]);
  const r = board(dir);
  assert.strictEqual(r.status, 0, r.stderr.slice(0, 300));
  assert.ok(!/RangeError|call stack|\n\s+at /.test(r.stderr), 'no traceback: ' + r.stderr.slice(0, 300));
  const shown = parseBoard(r.stdout);
  assert.strictEqual(shown.stage, 'building');
  assert.deepStrictEqual(Object.keys(shown.rows), ['tasked', 'building']);
  assert.deepStrictEqual(shown.rows.tasked, { time: '2h 5m', entries: 1, blocked: 1, off: 0 });
  // the four bad lines were met and counted, not silently absent
  assert.ok(r.stdout.split('\n').includes('Skipped 4 unreadable journal line(s)'), r.stdout.slice(-300));
});

test('F4 e2e stage changes and a blocked stage through factory.sh end up in the board output', () => {
  const dir = makeProject({ stage: 'idea', git: true });
  const head = gitHead(dir);

  // session starts: the journal starts at the README stage
  assert.strictEqual(note(dir, 'session_start').status, 0);
  // /deploy typed too early: blocked, journaled
  const blocked = runHook('guard', typed(dir, 'deploy'));
  assert.strictEqual(blocked.json.decision, 'block', blocked.stdout + blocked.stderr);
  // /brief moves the stage; the next event (Stop) sees it
  writeReadme(dir, { stage: 'briefed' });
  assert.strictEqual(note(dir, 'stop').status, 0);
  // an agent denied at the new stage
  const denied = runHook('guard', skillCall(dir, 'deploy'));
  assert.strictEqual(denied.json.hookSpecificOutput.permissionDecision, 'deny', denied.stdout + denied.stderr);
  runHook('guard', typed(dir, 'operate'));
  // the README jumps to a stage no transition leads to from here: marked, the event passes
  writeReadme(dir, { stage: 'deployed' });
  const passed = runHook('guard', skillCall(dir, 'board'));
  assert.deepStrictEqual([passed.status, passed.stdout], [0, ''], passed.stderr);

  const journal = readJournal(dir);
  assert.deepStrictEqual(journal.map((l) => [l.event, l.to || l.stage]), [
    ['transition', 'idea'], ['block', 'idea'], ['transition', 'briefed'], ['block', 'briefed'], ['block', 'briefed'],
    ['off-blueprint', 'deployed'],
  ]);
  for (const l of journal) assert.match(l.ts, TS_RE);
  assert.deepStrictEqual(journal.filter((l) => l.to).map((l) => l.sha), [head, head, head]);

  // the whole run took well under a minute
  const r = board(dir);
  assert.strictEqual(r.stdout, [
    'Stage: deployed',
    '',
    '| Stage | Time spent | Entries | Blocked | Off-blueprint |',
    '|---|---|---|---|---|',
    '| idea | <1m | 1 | 1 | 0 |',
    '| briefed | <1m | 1 | 2 | 0 |',
    '| deployed (now) | <1m | 1 | 0 | 1 |',
    '',
  ].join('\n'));
  // the plugin's `factory` CLI shows the same run in the status line
  const line = spawnSync(process.execPath, [path.join(REPO, 'bin', 'factory'), 'statusline'], { cwd: dir, encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' }, input: JSON.stringify({ model: { display_name: 'Opus' }, workspace: { project_dir: dir } }) });
  assert.strictEqual(line.status, 0, line.stderr);
  assert.match(line.stdout, /^Factory .*Opus.*deployed/);
});

// --- `factory.mjs statusline`: the Claude Code status line (F4.6–F4.8) ---

const STATUS_INPUT = { model: { display_name: 'Opus' }, context_window: { used_percentage: 33.6 } };
const TASKS = ['# Tasks', '', '- [x] T1 done', '- [x] T2 done', '- [~] T3 building', '- [ ] T4 next', '- [ ] T5 later',
  '- [ ] ~~T6 removed~~', ''].join('\n');
const statusline = (dir, input, env = { NO_COLOR: '1' }) => runFactory(['statusline'], { cwd: dir, env,
  input: typeof input === 'string' ? input : JSON.stringify({ ...STATUS_INPUT, workspace: { project_dir: dir }, ...input }) });
const setNextOperate = (dir, date) => {
  const file = path.join(dir, 'specs/README.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('- Next operate: —', '- Next operate: ' + date));
};

test('F4.6 statusline prints the Factory label, model, stage, tasks per column, gate marks and context on one line', () => {
  const product = '# Product\n\n- F1.1 WHEN x THE SYSTEM SHALL y.\n';
  const dir = makeProject({ stage: 'building', files: { 'specs/tasks.md': TASKS, 'specs/PRODUCT.md': product } });
  writeJournal(dir, [
    { ts: '2026-12-01T10:00:00Z', event: 'approval', stage: 'briefed', gate: 'product', bound: runtimeBound(dir, 'product') },
    { ts: '2026-12-01T11:00:00Z', event: 'approval', stage: 'tech-planned', gate: 'stack', bound: 'sha256:old' },
  ]);
  const r = statusline(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, 'Factory · [Opus] · building · 2 todo 1 wip 2 test · gates product ✓ stack ! deploy · · ctx 34%\n');
});

test('F4.6 statusline counts ticked tasks as ready once README verify.md is confirmed', () => {
  const dir = makeProject({ stage: 'verified', statuses: { 'verify.md': 'confirmed' }, files: { 'specs/tasks.md': TASKS } });
  assert.match(statusline(dir).stdout, / · 2 todo 1 wip 2 ready · /);
});

test('F4.7 statusline adds `operate due` only when README Next operate is a past date', () => {
  const past = makeProject({ stage: 'operating' });
  setNextOperate(past, '2000-01-01');
  assert.match(statusline(past).stdout, / · operate due · /);
  const future = makeProject({ stage: 'operating' });
  setNextOperate(future, '2999-01-01');
  assert.doesNotMatch(statusline(future).stdout, /operate due/);
});

test('F4.8 statusline leaves out what it cannot read and still exits 0', () => {
  const broken = makeProject({ stage: 'tasked', blueprint: '{ not json' });
  const r = statusline(broken);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, 'Factory · [Opus] · tasked · ctx 34%\n');
  const garbage = statusline(makeProject({ stage: 'briefed' }), 'not json');
  assert.strictEqual(garbage.status, 0, garbage.stderr);
  assert.match(garbage.stdout, /^Factory · briefed · gates product · stack · deploy ·\n$/);
  const outside = runFactory(['statusline'], { input: '', env: { NO_COLOR: '1' } });
  assert.deepStrictEqual([outside.status, outside.stdout], [0, 'Factory\n']);
});

test('F4.9 statusline paints gruvbox colors, and none when NO_COLOR is set', () => {
  const dir = makeProject({ stage: 'building', files: { 'specs/tasks.md': TASKS } });
  const colored = statusline(dir, {}, { NO_COLOR: '' }).stdout;
  assert.ok(colored.includes('\x1b[1;38;2;254;128;25mFactory\x1b[0m'), 'bold gruvbox orange label: ' + JSON.stringify(colored));
  assert.ok(colored.includes('\x1b[1;38;2;250;189;47mbuilding\x1b[0m'), 'bold gruvbox yellow stage');
  assert.ok(colored.includes('\x1b[38;2;131;165;152m1 wip\x1b[0m'), 'gruvbox blue wip');
  assert.strictEqual(colored.replace(/\x1b\[[0-9;]*m/g, ''), statusline(dir).stdout);
  assert.doesNotMatch(statusline(dir).stdout, /\x1b/);
});

// --- status-line buttons and `factory.mjs repo` (F4.10, F4.11) ---

const REPO_INPUT = { workspace: { repo: { host: 'github.com', owner: 'acme', name: 'shop' } } };
const osc8 = (url, text) => `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\`;
const withTickets = (dir, where) => fs.writeFileSync(path.join(dir, 'AGENTS.md'),
  `# AGENTS.md\n\n## Stack & commands\n\n- Test: none\n- Tickets: ${where}\n`);

test('F4.10 statusline ends with a clickable repo link and, with Tickets: github, a link to the repo projects', () => {
  const dir = makeProject({ stage: 'building' });
  withTickets(dir, 'github acme 3');
  const r = statusline(dir, { workspace: { project_dir: dir, ...REPO_INPUT.workspace } });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(r.stdout.endsWith(` · ${osc8('https://github.com/acme/shop', '⎇ repo')} · `
    + `${osc8('https://github.com/acme/shop/projects', '☰ tickets')}\n`), JSON.stringify(r.stdout));
});

test('F4.10 statusline links Tickets: local to specs/tickets.md only when it exists, and shows no repo link without a repo', () => {
  const dir = makeProject({ stage: 'building' });
  withTickets(dir, 'local');
  assert.doesNotMatch(statusline(dir).stdout, /\x1b\]8;;/, 'no repo, no tickets.md: no links');
  fs.writeFileSync(path.join(dir, 'specs/tickets.md'), '- [ ] #1 first\n');
  const url = require('node:url').pathToFileURL(path.join(dir, 'specs/tickets.md')).href;
  assert.ok(statusline(dir).stdout.endsWith(` · ${osc8(url, '☰ tickets')}\n`));
  const bad = statusline(dir, { workspace: { project_dir: dir, repo: { host: 'github.com', owner: 'a b', name: 'x' } } });
  assert.doesNotMatch(bad.stdout, /⎇ repo/, 'an owner that is not a URL part gives no link');
});

test('F4.11 repo prints the web URL of origin (ssh or https) and `repo open` hands it to the browser', () => {
  const dir = makeProject({ stage: 'idea', git: true });
  const none = runFactory(['repo'], { cwd: dir });
  assert.strictEqual(none.status, 1);
  assert.match(none.stderr, /no git remote `origin`/);
  for (const remote of ['git@github.com:acme/shop.git', 'https://github.com/acme/shop.git', 'ssh://git@github.com/acme/shop']) {
    spawnSync('git', ['-C', dir, 'remote', 'remove', 'origin']);
    spawnSync('git', ['-C', dir, 'remote', 'add', 'origin', remote]);
    const r = runFactory(['repo'], { cwd: dir });
    assert.deepStrictEqual([r.status, r.stdout], [0, 'https://github.com/acme/shop\n'], remote);
  }
  const got = path.join(dir, 'opened.txt');
  const browser = path.join(dir, 'browser.sh');
  fs.writeFileSync(browser, `#!/bin/sh\nprintf '%s' "$1" > '${got}'\n`, { mode: 0o755 });
  const opened = runFactory(['repo', 'open'], { cwd: dir, env: { BROWSER: browser } });
  assert.strictEqual(opened.status, 0, opened.stderr);
  assert.strictEqual(fs.readFileSync(got, 'utf8'), 'https://github.com/acme/shop');
  assert.strictEqual(runFactory(['repo', 'nope'], { cwd: dir }).status, 1);
});

// --- F4.12–F4.14: token metering from the session transcript ---

/** One transcript row of an assistant message (Claude Code writes one row per content block, the usage repeated). */
const assistantRow = (id, [input, cw, cr, out], content = [{ type: 'text', text: 'ok' }]) => JSON.stringify({ type: 'assistant',
  message: { id, role: 'assistant', content, usage: { input_tokens: input, cache_creation_input_tokens: cw,
    cache_read_input_tokens: cr, output_tokens: out } } }) + '\n';
const userRow = (text) => JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n';
const tokenLines = (dir) => readJournal(dir).filter((l) => l.event === 'tokens');
const pick = (l) => [l.stage, l.skill, l.in, l.cw, l.cr, l.out];

test('F4.12 Stop meters the transcript since its last metered point: each message once, at the README stage', () => {
  const dir = makeProject({ stage: 'building' });
  const transcript = path.join(dir, 'session.jsonl');
  const stop = () => runHook('note', loadEvent('stop', { cwd: dir, transcript_path: transcript }));
  fs.writeFileSync(transcript, userRow('<command-name>/build</command-name>')
    + assistantRow('m1', [10, 100, 1000, 5]) + assistantRow('m1', [10, 100, 1000, 5], [{ type: 'tool_use', name: 'Bash' }])
    + assistantRow('m2', [1, 20, 300, 7]));
  assert.strictEqual(stop().status, 0);
  assert.deepStrictEqual(tokenLines(dir).map(pick), [['building', 'build', 11, 120, 1300, 12]]);
  const [first] = tokenLines(dir);
  assert.match(first.ts, TS_RE);
  assert.strictEqual(first.src, 'session.jsonl');
  // nothing new → no line
  stop();
  assert.strictEqual(tokenLines(dir).length, 1);
  // new rows only; a message split across two Stops (m3) counts once; an unfinished last line waits for the next Stop
  fs.appendFileSync(transcript, assistantRow('m3', [2, 0, 400, 3]));
  stop();
  fs.appendFileSync(transcript, assistantRow('m3', [2, 0, 400, 3]) + assistantRow('m4', [1, 1, 1, 1]) + '{"type":"assist');
  stop();
  assert.deepStrictEqual(tokenLines(dir).slice(1).map(pick), [['building', null, 2, 0, 400, 3], ['building', null, 1, 1, 1, 1]]);
  fs.appendFileSync(transcript, 'ant","message":{"id":"m5","usage":{"input_tokens":4,"output_tokens":1}}}\n');
  stop();
  assert.deepStrictEqual(pick(tokenLines(dir)[3]), ['building', null, 4, 0, 0, 1]);
  // the stage sync is untouched: tokens lines never count as stage changes
  assert.ok(readJournal(dir).every((l) => l.event !== 'off-blueprint'));
});

test('F4.12 SubagentStop meters the subagent\'s own transcript', () => {
  const dir = makeProject({ stage: 'building' });
  const agent = path.join(dir, 'agent-a1.jsonl');
  fs.writeFileSync(agent, assistantRow('s1', [3, 30, 300, 9]));
  const event = { ...loadEvent('stop', { cwd: dir, transcript_path: path.join(dir, 'main.jsonl') }),
    hook_event_name: 'SubagentStop', agent_id: 'a1', agent_transcript_path: agent };
  assert.strictEqual(runHook('note', event).status, 0);
  assert.deepStrictEqual(tokenLines(dir).map((l) => [l.src, l.in, l.cw, l.cr, l.out]), [['agent-a1.jsonl', 3, 30, 300, 9]]);
});

test('F4.13 a missing or unreadable transcript writes no tokens line and never blocks or fails the event', () => {
  const dir = makeProject({ stage: 'building' });
  const garbage = path.join(dir, 'garbage.jsonl');
  fs.writeFileSync(garbage, 'not json\n{"type":"assistant","message":{"usage":"x"}}\n[1,2]\n');
  for (const transcript of [path.join(dir, 'missing.jsonl'), dir, garbage, 42, undefined]) {
    const r = runHook('note', loadEvent('stop', { cwd: dir, transcript_path: transcript }));
    assert.deepStrictEqual([r.status, r.stdout], [0, ''], String(transcript));
  }
  assert.deepStrictEqual(tokenLines(dir), []);
  // not a project: nothing written anywhere, exit 0
  const r = runHook('note', loadEvent('stop', { cwd: path.dirname(dir), transcript_path: garbage }));
  assert.strictEqual(r.status, 0);
});

test('F4.14 board shows tokens and cost units per stage when the journal has tokens lines', () => {
  const dir = makeProject({ stage: 'building' });
  writeJournal(dir, [
    { ts: '2026-01-01T00:00:00Z', event: 'transition', from: null, to: 'tasked', sha: null },
    { ts: '2026-01-01T00:01:00Z', event: 'tokens', stage: 'tasked', in: 1000, cw: 2000, cr: 10000, out: 100 },
    { ts: '2026-01-01T00:02:00Z', event: 'transition', from: 'tasked', to: 'building', sha: null },
    { ts: '2026-01-01T00:03:00Z', event: 'tokens', stage: 'building', in: 10, cw: 0, cr: 1000, out: 10 },
    { ts: '2026-01-01T00:04:00Z', event: 'tokens', stage: 'building', in: 0, cw: 400, cr: 0, out: 0 },
    { ts: '2026-01-01T00:05:00Z', event: 'tokens', stage: 'building', in: 'x', cw: 1, cr: 1, out: 1 }, // unreadable: skipped
  ]);
  const out = runFactory(['board'], { cwd: dir }).stdout;
  const table = out.slice(out.indexOf('| Stage | Tokens | Cost units |'));
  assert.deepStrictEqual(table.trimEnd().split('\n').slice(0, 5), [
    '| Stage | Tokens | Cost units |', '|---|---|---|',
    '| tasked | 13.1k | 5.0k |', // 1000 + 1.25·2000 + 0.1·10000 + 5·100
    '| building | 1.4k | 0.7k |', // 1020 + 400 tokens; 10 + 0.1·1000 + 5·10 + 1.25·400 = 660
    '| Total | 14.5k | 5.7k |',
  ]);
  // no tokens lines → no tokens table
  const plain = makeProject({ stage: 'building' });
  writeJournal(plain, [{ ts: '2026-01-01T00:00:00Z', event: 'transition', from: null, to: 'building', sha: null }]);
  assert.ok(!runFactory(['board'], { cwd: plain }).stdout.includes('| Tokens |'));
});

test('F4.14 board sums the `### Factory scores` rows of verify.md per scorer: runs, mean score, passed', () => {
  const dir = makeProject({ stage: 'verified', files: { 'specs/verify.md': [
    '# Verify', '', '## Round 1', '', '### Factory scores · self-graded',
    '| Scorer | Label | Score | Pass | Evidence |', '|---|---|---|---|---|',
    '| Spec sufficiency | sufficient | 1 | yes | no question |',
    '| Flow efficiency | one-extra | 0.5 | no | verify r2 · review r1 · off 0 |', '',
    '### Factory feedback', '- None', '', '## Round 2', '', '### Factory scores · self-graded',
    '| Scorer | Label | Score | Pass | Evidence |', '|---|---|---|---|---|',
    '| Spec sufficiency | answered-in-chat | 0.5 | no | asked the port |',
    '| Spec sufficiency | broken | 7 | yes | out of range: skipped |', '',
    '## Notes', '| Spec sufficiency | x | 1 | yes | not under a scores heading |', '',
  ].join('\n') } });
  const out = runFactory(['board'], { cwd: dir }).stdout;
  const table = out.slice(out.indexOf('| Scorer | Runs |'));
  assert.deepStrictEqual(table.trimEnd().split('\n'), [
    '| Scorer | Runs | Mean score | Passed |', '|---|---|---|---|',
    '| Spec sufficiency | 2 | 0.75 | 1/2 |',
    '| Flow efficiency | 1 | 0.50 | 0/1 |',
  ]);
  // no scores in verify.md → no scores table
  assert.ok(!runFactory(['board'], { cwd: makeProject({ stage: 'building' }) }).stdout.includes('| Scorer |'));
});
