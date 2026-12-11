'use strict';
// F1 — the blueprint: the flow in one file (specs/PRODUCT.md → F1.1–F1.11).
// F1.1–F1.4, F1.7 read the repo's real blueprint.json, skills and docs (read-only);
// F1.5, F1.6 and the e2e run the runtime as a subprocess in temp dirs (helpers.cjs).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { REPO, tempDir, makeProject, loadEvent, runHook, runHook: runHookAt, runFactory, readJournal, repoPath } = require('./helpers.cjs');

const readRepo = (rel) => fs.readFileSync(repoPath(rel), 'utf8');
const blueprintPath = path.join(REPO, 'blueprint.json');
const blueprint = () => JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

/** SKILL.md of a skill: skills/<name>/ or, for the delivery template skills, templates/<name>/. */
function skillFile(name) {
  for (const base of ['skills', 'templates']) {
    const rel = path.join(base, name, 'SKILL.md');
    if (fs.existsSync(path.join(REPO, rel))) return rel;
  }
  return null;
}

/** Every skill file + FACTORY.md, AGENTS.md, README.md: the places F1.2 / F1.7 speak about. */
function docFiles() {
  const out = [];
  for (const base of ['skills', 'templates']) {
    for (const name of fs.readdirSync(path.join(REPO, base)).sort()) {
      const rel = path.join(base, name, 'SKILL.md');
      if (fs.existsSync(path.join(REPO, rel))) out.push(rel);
    }
  }
  return out.concat(['FACTORY.md', 'AGENTS.md', 'README.md']);
}

/** Lower case, markdown emphasis / code marks removed, whitespace runs → one space (line wraps vanish). */
const norm = (s) => s.toLowerCase().replace(/[`*]/g, '').replace(/\s+/g, ' ').trim();

/** Text around every match of `re` in normalised `text` (± `span` characters). */
function windows(text, re, span) {
  const out = [];
  for (const m of text.matchAll(new RegExp(re.source, 'g' + re.flags.replace('g', '')))) {
    out.push(text.slice(Math.max(0, m.index - span), m.index + m[0].length + span));
  }
  return out;
}

const typed = (dir, command) => loadEvent('user_prompt_expansion', { cwd: dir, command_name: command, prompt: '/' + command });
const skillCall = (dir, skill) => loadEvent('pre_tool_use_skill', { cwd: dir, tool_input: { skill } });

test('F1.1 one JSON blueprint at the project root defines every stage, transition (from, to, condition) and gate', () => {
  const rootJson = fs.readdirSync(REPO).filter((f) => /blueprint/i.test(f));
  assert.deepStrictEqual(rootJson, ['blueprint.json'], 'exactly one blueprint file at the root');
  const bp = blueprint();
  assert.ok(bp.stages && typeof bp.stages === 'object' && !Array.isArray(bp.stages));
  const names = Object.keys(bp.stages);
  // every stage of the pipeline (AGENTS.md → Pipeline) is a stage of the blueprint
  for (const s of ['factory-start', 'discovery', 'brief', 'tech-plan', 'tech-review', 'backlog', 'build', 'verify', 'deploy', 'operate']) {
    assert.ok(names.includes(s), 'stage ' + s + ' is in the blueprint');
  }
  assert.ok(names.includes(bp.start), '`start` names a stage');
  for (const [name, stage] of Object.entries(bp.stages)) {
    assert.ok(skillFile(stage.skill), name + ': its skill `' + stage.skill + '` exists');
    // transitions: from = this stage, to = `stage`, condition = `when`
    assert.ok(Array.isArray(stage.to) && stage.to.length > 0, name + ': has transitions');
    for (const t of stage.to) {
      assert.ok(names.includes(t.stage), name + ': transition to a defined stage, got ' + JSON.stringify(t.stage));
      assert.ok(typeof t.when === 'string' && t.when.trim(), name + ' → ' + t.stage + ': has a condition');
    }
    // gates: an object per stage (may be empty), each gate says whether it is hard and when it opens
    assert.ok(stage.gates && typeof stage.gates === 'object' && !Array.isArray(stage.gates), name + ': has `gates`');
    for (const [gateName, gate] of Object.entries(stage.gates)) {
      assert.strictEqual(typeof gate.hard, 'boolean', name + '.' + gateName + ': `hard` is true / false');
      assert.ok(typeof gate.when === 'string' && gate.when.trim(), name + '.' + gateName + ': has `when`');
    }
  }
  // every stage skill of this repo is a stage of the blueprint (approve, repo, tickets are not stages)
  for (const dir of fs.readdirSync(repoPath('.claude/skills'))) {
    if (['approve', 'repo', 'tickets'].includes(dir) || !skillFile(dir)) continue;
    assert.ok(names.some((n) => bp.stages[n].skill === dir), 'skill ' + dir + ' is a blueprint stage');
  }
});

// F1.2 — what "restated" means here, precisely. A transition is (from, to, condition); a file restates it when
//   (a) it contains the condition text (`stages.<s>.to[].when` of ≥ 4 words, or any run of 6 consecutive
//       words of one — compared after norm()) AND names the transition's target stage (`tech-plan`,
//       `/tech-plan`) within the 100 characters that follow: condition + destination = a route;
//   (b) a stage skill does not name `blueprint.json` + `stages.<stage>.to`; FACTORY.md / AGENTS.md /
//       README.md do not name `blueprint.json`;
//   (c) a `Next:` of a skill — at a line's start or inside it — names a stage command (`/build`, …) instead of the blueprint.
// Not caught: a paraphrase sharing no 6-word run with the blueprint (e.g. "N ≥ Max → ask"); conditions
// of < 4 words; a condition kept as a stop precondition without its destination ("tasks.md missing /
// outdated / not confirmed → stop" — the route stays in the blueprint); a destination named > 100
// characters later or before the condition; routing prose with no `Next:`; restated `requires`, `sets`, `entries`, gate or `max_rounds` conditions.
test('F1.2 a transition condition is stated only in the blueprint; skills and docs name it', () => {
  const bp = blueprint();
  const docs = docFiles().map((rel) => ({ rel, text: norm(readRepo(rel)) }));
  const restated = [];
  for (const [name, stage] of Object.entries(bp.stages)) {
    for (const t of stage.to) {
      const words = norm(t.when).split(' ');
      if (words.length < 4) continue;
      const runs = new Set([words.join(' ')]);
      for (let i = 0; i + 6 <= words.length; i++) runs.add(words.slice(i, i + 6).join(' '));
      const target = new RegExp('(^|[^\\w-])/?' + t.stage + '(?![\\w-])');
      for (const doc of docs) {
        for (const r of runs) {
          let at = -1;
          while ((at = doc.text.indexOf(r, at + 1)) !== -1) {
            const after = doc.text.slice(at + r.length, at + r.length + 100);
            if (target.test(after)) restated.push(doc.rel + ' restates ' + name + ' → ' + t.stage + ': "' + r + '" + "' + after + '"');
          }
        }
      }
    }
  }
  assert.deepStrictEqual(restated, [], 'transition conditions restated outside blueprint.json');

  const unnamed = [];
  for (const [name, stage] of Object.entries(bp.stages)) {
    const text = readRepo(skillFile(stage.skill));
    // F1.8: `factory.mjs next <stage>` prints the blueprint's transitions — naming it names the blueprint
    const viaNext = text.includes('factory next ' + name);
    const viaFile = text.includes('blueprint.json') && text.includes('stages.' + name + '.to');
    if (!viaNext && !viaFile) unnamed.push(skillFile(stage.skill));
  }
  for (const rel of ['FACTORY.md', 'AGENTS.md', 'README.md']) {
    if (!readRepo(rel).includes('blueprint.json')) unnamed.push(rel);
  }
  assert.deepStrictEqual(unnamed, [], 'files that do not name the blueprint for their transitions');

  const commands = Object.keys(bp.stages).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const commandRe = new RegExp('(^|[^\\w/.-])/(' + commands + ')(?![\\w-])');
  const routed = [];
  for (const rel of docFiles().filter((f) => f.endsWith('SKILL.md'))) {
    readRepo(rel).split('\n').forEach((line, i) => {
      const at = line.search(/(^|[^\w])Next:/);
      if (at === -1) return;
      const rest = line.slice(at);
      // names the blueprint (the file or F1.8 `factory next`), or shows only the placeholder `/<command>`
      const names = /blueprint\.json|factory next |\/<command>/.test(rest);
      if (commandRe.test(rest) || !names) routed.push(rel + ':' + (i + 1) + ': ' + line.trim());
    });
  }
  assert.deepStrictEqual(routed, [], '`Next:` lines that route by themselves instead of naming the blueprint');
});

test('F1.3 the three hard gates stay stated in AGENTS.md and in their skills', () => {
  const bp = blueprint();
  const hard = {};
  for (const [name, stage] of Object.entries(bp.stages)) {
    for (const [gateName, gate] of Object.entries(stage.gates)) if (gate.hard === true) hard[gateName] = name;
  }
  assert.deepStrictEqual(hard, { product: 'brief', stack: 'tech-plan', deploy: 'deploy' });

  const agents = norm(readRepo('AGENTS.md'));
  const rule = windows(agents, /three hard gates/, 400);
  assert.strictEqual(rule.length, 1, 'AGENTS.md states "Three hard gates" once');
  for (const part of ['never skipped', 'product confirmed', '/brief', 'stack & architecture', '/tech-plan', 'deploy (/deploy']) {
    assert.ok(rule[0].includes(part), 'AGENTS.md hard-gate rule names: ' + part);
  }
  const inSkill = {
    brief: ['hard gate', 'product confirmed', 'header: gate:product'],
    'tech-plan': ['hard gate', 'stack & architecture', 'header: gate:stack'],
    deploy: ['hard gate', 'before every run of the deploy command', 'header: gate:deploy'],
  };
  for (const [skill, parts] of Object.entries(inSkill)) {
    const text = norm(readRepo(skillFile(skill)));
    for (const part of parts) assert.ok(text.includes(part), skill + ' skill states: ' + part);
  }
});

test('F1.4 every condition is marked machine or judgement', () => {
  const bp = blueprint();
  const seen = new Set();
  const conditionPaths = [];
  let conditions = 0;
  (function walk(node, where) {
    if (Array.isArray(node)) return node.forEach((v, i) => walk(v, where + '[' + i + ']'));
    if (!node || typeof node !== 'object') return undefined;
    const isCondition = typeof node.when === 'string';
    if (isCondition || 'check' in node) {
      assert.ok(isCondition, where + ': `check` without a condition');
      assert.ok(['machine', 'judgement'].includes(node.check), where + ': check = ' + JSON.stringify(node.check));
      seen.add(node.check);
      conditionPaths.push(where);
      conditions++;
    }
    for (const [k, v] of Object.entries(node)) walk(v, where + '.' + k);
    return undefined;
  })(bp, 'blueprint');
  assert.deepStrictEqual([...seen].sort(), ['judgement', 'machine']);
  assert.ok(conditions > 0, 'the blueprint has conditions');
  // every transition (`stages.*.to[]`) is a condition of its own: counted alone, not with `sets` and gates
  let transitions = 0;
  for (const [name, stage] of Object.entries(bp.stages)) {
    assert.ok(Array.isArray(stage.to) && stage.to.length > 0, 'stages.' + name + '.to: a stage without a transition');
    stage.to.forEach((t, i) => {
      const where = 'stages.' + name + '.to[' + i + ']';
      assert.ok(typeof t.when === 'string' && t.when.trim(), where + ': a transition without a condition');
      assert.ok(['machine', 'judgement'].includes(t.check), where + ': check = ' + JSON.stringify(t.check));
      transitions++;
    });
  }
  // exactly the `stages.*.to[]` entries of the blueprint: none skipped, and the walk above met each one as a condition
  const inBlueprint = Object.values(bp.stages).reduce((n, stage) => n + stage.to.length, 0);
  assert.strictEqual(transitions, inBlueprint, 'every `stages.*.to[]` entry was visited');
  const walked = conditionPaths.filter((p) => /^blueprint\.stages\.[^.[\]]+\.to\[\d+\]$/.test(p));
  assert.strictEqual(walked.length, inBlueprint, 'every `stages.*.to[]` entry is a condition with a `check`');
  // `requires` predicates are decidable from files by definition: only the known predicate names
  const predicates = new Set();
  (function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return undefined;
    if (Array.isArray(node.requires)) node.requires.forEach((r) => predicates.add(r.predicate));
    Object.values(node).forEach(walk);
    return undefined;
  })(bp);
  for (const p of predicates) {
    assert.ok(['stage_in', 'artifact_status', 'last_round_verdict', 'product_size', 'tasks_all_ticked', 'approval'].includes(p), 'predicate ' + p);
  }
});

const transition = (stage) => ({ stage, when: 'always', check: 'machine' });
const writeBlueprint = (bp) => {
  const file = path.join(tempDir(), 'blueprint.json');
  fs.writeFileSync(file, JSON.stringify(bp));
  return file;
};
const lines = (s) => s.split('\n').filter(Boolean);

test('F1.5 check lists a transition to an unknown stage, an unreachable stage and a stage without a transition, and exits 1', () => {
  const file = writeBlueprint({
    version: 1,
    start: 'a',
    stages: {
      a: { to: [transition('b'), transition('ghost')] },
      b: { to: [transition('a')] },
      island: { to: [transition('a')] },
      end: { to: [] },
    },
  });
  const bad = runFactory(['check', file]);
  assert.strictEqual(bad.status, 1);
  assert.deepStrictEqual(lines(bad.stdout).sort(), [
    'a: transition to unknown stage "ghost"',
    'end: stage unreachable from the start',
    'end: stage without a transition',
    'island: stage unreachable from the start',
  ]);
  assert.match(bad.stderr, /4 finding\(s\)/);

  const good = runFactory(['check', writeBlueprint({ version: 1, start: 'a', stages: { a: { to: [transition('b')] }, b: { to: [transition('a')] } } })]);
  assert.strictEqual(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /ok — 2 stages/);
  assert.strictEqual(good.stderr, '');
});

test('F1.5 check validates the blueprint against schemas/blueprint.schema.json: unknown keys, wrong values, missing fields', () => {
  const schema = JSON.parse(fs.readFileSync(path.join(REPO, 'schemas', 'blueprint.schema.json'), 'utf8'));
  assert.strictEqual(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.strictEqual(blueprint().$schema, './schemas/blueprint.schema.json', 'the blueprint names its schema for editors');
  const gate = { hard: false, recommended: true, when: 'always', check: 'machine', binds: null };
  const bad = runFactory(['check', writeBlueprint({
    version: 1,
    start: 'a',
    stages: {
      a: { to: [{ ...transition('b'), check: 'maybe' }], gates: { old: { ...gate, open_when: 'x' } } },
      b: { to: [{ stage: 'a', check: 'machine' }], 'x-vendor': { any: 1 } },
    },
  })]);
  assert.strictEqual(bad.status, 1);
  assert.deepStrictEqual(lines(bad.stdout).sort(), [
    'schema $.stages.a.gates.old.open_when: unknown key',
    'schema $.stages.a.to[0].check: "maybe" is not one of machine, judgement',
    'schema $.stages.b.to[0]: `when` missing',
  ]);
});

test('F1.5 check allows `default_when` only on a soft gate with a Recommended option', () => {
  const soft = { hard: false, recommended: true, when: 'always', check: 'machine', binds: null };
  const dflt = { when: 'a fix task', check: 'machine' };
  const stages = (gates) => ({ a: { to: [transition('b')], gates }, b: { to: [transition('a')] } });
  const ok = runFactory(['check', writeBlueprint({ version: 1, start: 'a', stages: stages({ g: { ...soft, default_when: dflt } }) })]);
  assert.strictEqual(ok.status, 0, ok.stdout + ok.stderr);
  const bad = runFactory(['check', writeBlueprint({ version: 1, start: 'a', stages: stages({
    hard: { ...soft, hard: true, default_when: dflt },
    unprompted: { ...soft, recommended: false, default_when: dflt },
  }) })]);
  assert.strictEqual(bad.status, 1);
  assert.deepStrictEqual(lines(bad.stdout).sort(), [
    'a: gate hard: `default_when` on a gate that is hard or has no Recommended option',
    'a: gate unprompted: `default_when` on a gate that is hard or has no Recommended option',
  ]);
  // the real blueprint: every `default_when` sits on a soft gate with a Recommended option
  for (const [name, stage] of Object.entries(blueprint().stages)) {
    for (const [gateName, g] of Object.entries(stage.gates)) {
      if (g.default_when) assert.ok(!g.hard && g.recommended, name + '.' + gateName);
    }
  }
});

test('F1.8 `gates <stage>` prints each gate: name, hard or soft, its condition, and its `default_when` condition', () => {
  const bp = blueprint();
  const r = runFactory(['gates', 'build']);
  assert.strictEqual(r.status, 0, r.stderr);
  const expected = Object.entries(bp.stages.build.gates).flatMap(([name, g]) => [
    `${name} · ${g.hard ? 'hard' : 'soft' + (g.recommended === false ? ' · no Recommended' : '')} — ${g.when}`,
    ...(g.default_when ? ['  default: ' + g.default_when.when] : []),
  ]);
  assert.deepStrictEqual(lines(r.stdout), expected);
  assert.ok(lines(runFactory(['gates', 'deploy']).stdout).includes('deploy · hard — before every run of the Deploy command'));
  assert.strictEqual(runFactory(['gates', 'nope']).status, 1);
});

test('F1.5 property: check reports exactly the unknown targets, unreachable stages and dead ends of 120 generated blueprints', () => {
  let seed = 20261204; // fixed seed (mulberry32)
  const rnd = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => Math.floor(rnd() * n);
  const dir = tempDir();
  for (let i = 0; i < 120; i++) {
    const names = Array.from({ length: 1 + int(6) }, (_, k) => 's' + k);
    const stages = {};
    for (const name of names) {
      const to = [];
      for (let k = int(4); k > 0; k--) to.push(transition(rnd() < 0.15 ? 'ghost' + int(3) : names[int(names.length)]));
      stages[name] = { to };
    }
    const bp = { version: 1, start: 's0', stages };
    // the expected findings, computed here from the criterion
    const expected = [];
    const reached = new Set();
    const todo = ['s0'];
    while (todo.length) {
      const s = todo.pop();
      if (reached.has(s)) continue;
      reached.add(s);
      for (const t of stages[s].to) if (names.includes(t.stage)) todo.push(t.stage);
    }
    for (const name of names) {
      if (!stages[name].to.length) expected.push(name + ': stage without a transition');
      for (const t of stages[name].to) if (!names.includes(t.stage)) expected.push(name + ": transition to unknown stage " + JSON.stringify(t.stage));
      if (!reached.has(name)) expected.push(name + ': stage unreachable from the start');
    }
    const file = path.join(dir, 'bp' + i + '.json');
    fs.writeFileSync(file, JSON.stringify(bp));
    const r = runFactory(['check', file]);
    const got = lines(r.stdout).filter((l) => !/: ok — /.test(l));
    const input = 'failing input #' + i + ': ' + JSON.stringify(bp);
    assert.deepStrictEqual(got.sort(), expected.sort(), input);
    assert.strictEqual(r.status, expected.length ? 1 : 0, input);
  }
});

test('F1.6 a missing or invalid blueprint blocks every stage command (not the F2.6 ones) and names the file and the error', () => {
  const stageCommands = Object.entries(blueprint().stages).filter(([, s]) => s.guarded).map(([name]) => name);
  assert.deepStrictEqual(stageCommands, ['factory-start', 'brief', 'tech-plan', 'tech-review', 'backlog', 'build', 'verify', 'deploy', 'operate', 'ticket']);
  const cases = [
    { blueprint: false, error: /no such file or directory/i },
    { blueprint: '{"stages": {,}', error: /: line 1 column 13 \(char 12\)/ },
    { blueprint: '[1, 2]', error: /no `stages` object/ },
  ];
  // F9.4: a project without blueprint.json uses the plugin's — "missing" = neither exists: a plugin copy without one
  const bare = tempDir();
  fs.cpSync(path.join(REPO, 'runtime'), path.join(bare, 'runtime'), { recursive: true });
  fs.cpSync(path.join(REPO, 'hooks'), path.join(bare, 'hooks'), { recursive: true });
  const bareHook = (payload) => {
    const r = spawnSync('sh', [path.join(bare, 'hooks', 'factory.sh'), 'guard'], { cwd: payload.cwd, input: JSON.stringify(payload), encoding: 'utf8' });
    let json = null;
    try { json = JSON.parse(r.stdout); } catch (e) { /* not JSON */ }
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
  };
  for (const c of cases) {
    const dir = makeProject({ stage: 'building', blueprint: c.blueprint });
    const missing = c.blueprint === false;
    const file = path.join(missing ? bare : dir, 'blueprint.json');
    const runHook = (mode, payload) => (missing ? bareHook(payload) : runHookAt(mode, payload));
    for (const command of stageCommands) {
      const r = runHook('guard', typed(dir, command));
      assert.strictEqual(r.status, 0, command + ': ' + r.stderr);
      assert.ok(r.json, command + ': a block answer, got ' + JSON.stringify(r.stdout));
      assert.strictEqual(r.json.decision, 'block', command);
      assert.ok(r.json.reason.startsWith(command + ' blocked: blueprint error: ' + file + ': '), command + ': ' + r.json.reason);
      assert.match(r.json.reason, c.error, command);
    }
    // an agent Skill call of a stage is denied the same way
    const call = runHook('guard', skillCall(dir, 'build'));
    assert.strictEqual(call.json.hookSpecificOutput.permissionDecision, 'deny');
    assert.ok(call.json.hookSpecificOutput.permissionDecisionReason.includes(file));
    assert.match(call.json.hookSpecificOutput.permissionDecisionReason, c.error);
    // F2.6: never blocked
    for (const command of ['board', 'architecture', 'discovery', 'factory-upgrade', 'factory-remove']) {
      const r = runHook('guard', typed(dir, command));
      assert.deepStrictEqual([r.status, r.stdout], [0, ''], command + ' is not blocked: ' + r.stdout + r.stderr);
    }
  }
});

test('F1.6 a blueprint nested too deep to read is not valid JSON: stage commands blocked, check and migrate exit 1, file and error named', () => {
  const deep = '['.repeat(200000) + ']'.repeat(200000);
  const noTrace = (text, label) => assert.ok(!/RangeError|call stack|\n\s+at /.test(text), label + ': no traceback, got ' + text.slice(0, 300));
  const dir = makeProject({ stage: 'building', blueprint: deep });
  const file = path.join(dir, 'blueprint.json');
  for (const command of ['brief', 'build', 'deploy']) {
    const r = runHook('guard', typed(dir, command));
    assert.strictEqual(r.status, 0, command + ': ' + r.stderr.slice(0, 300));
    assert.ok(r.json, command + ': a block answer, got ' + JSON.stringify(r.stdout.slice(0, 300)));
    assert.strictEqual(r.json.decision, 'block', command);
    assert.ok(r.json.reason.startsWith(command + ' blocked: blueprint error: ' + file + ': '), command + ': ' + r.json.reason.slice(0, 300));
    assert.match(r.json.reason, /line 1 column \d+/, command);
    noTrace(r.json.reason + r.stderr, command);
  }
  const call = runHook('guard', skillCall(dir, 'build'));
  assert.strictEqual(call.json && call.json.hookSpecificOutput.permissionDecision, 'deny', call.stderr.slice(0, 300));
  assert.ok(call.json.hookSpecificOutput.permissionDecisionReason.includes('blueprint error: ' + file + ': '));
  // F2.6: never blocked
  const free = runHook('guard', typed(dir, 'board'));
  assert.deepStrictEqual([free.status, free.stdout], [0, ''], free.stderr.slice(0, 300));

  // check: one finding on stderr, exit 1
  const check = runFactory(['check', file], { cwd: dir });
  assert.strictEqual(check.status, 1, check.stderr.slice(0, 300));
  assert.strictEqual(check.stdout, '');
  assert.match(check.stderr, /^\S+:\d+: blueprint error: .+: .+: line 1 column \d+ \(char \d+\)\n$/);
  assert.ok(check.stderr.replace(/^\S+:\d+: /, "").startsWith('blueprint error: ' + file + ': '), check.stderr.slice(0, 300));
  noTrace(check.stderr, 'check');

  // migrate: the error, exit 1, no journal started
  const journalBefore = readJournal(dir); // the blocks above
  const migrate = runFactory(['migrate'], { cwd: dir });
  assert.strictEqual(migrate.status, 1, migrate.stderr.slice(0, 300));
  assert.strictEqual(migrate.stdout, '');
  assert.ok(migrate.stderr.replace(/^\S+:\d+: /, "").startsWith('migrate error: blueprint error: ' + file + ': '), migrate.stderr.slice(0, 300));
  assert.match(migrate.stderr, /line 1 column \d+/);
  noTrace(migrate.stderr, 'migrate');
  assert.deepStrictEqual(readJournal(dir), journalBefore, 'migrate wrote no journal line');
});

// F1.7 — "one version" is asserted per decision as: the blueprint holds the decided value, and every
// place in the skills / docs that speaks about the topic uses the same wording (no second version).
// The last clause (a rule one file omits → the skill's fuller rule) is how the other reported
// disagreements were settled; it has no value of its own to assert — F1.2 keeps them from coming back.
test('F1.7 each reported disagreement has one version', () => {
  const bp = blueprint();
  const docs = docFiles().map((rel) => ({ rel, text: norm(readRepo(rel)) }));
  const problems = [];

  // 1. old `done` with verify not confirmed → building
  const fromDone = bp.stages['factory-upgrade'].sets.filter((s) => s.from.includes('done'));
  assert.deepStrictEqual(fromDone.map((s) => [s.stage, s.when]).sort(), [
    ['building', 'old stage `done` and verify not `confirmed`'],
    ['verified', 'old stage `done` and verify `confirmed`'],
  ]);
  let doneMappings = 0;
  for (const rel of docFiles()) {
    // a stage rename: the old stage name in code marks, then an arrow — "`done` → …" (raw text, wraps joined)
    for (const w of windows(readRepo(rel).replace(/\s+/g, ' '), /`done` (→|->) /, 60)) {
      doneMappings++;
      if (!w.includes('building')) problems.push(rel + ': old `done` mapped without **building**: "' + w + '"');
    }
  }
  assert.ok(doneMappings >= 1, 'the scan found a "`done` → …" mapping in the skills / docs to check, got ' + doneMappings);

  // 2. any new feature → /tech-plan, only changed criteria → /backlog
  const briefTo = bp.stages.brief.to;
  const newFeature = briefTo.filter((t) => /any new feature/.test(t.when));
  const onlyCriteria = briefTo.filter((t) => /only criteria/.test(t.when));
  assert.deepStrictEqual(newFeature.map((t) => t.stage), ['tech-plan'], 'any new feature → tech-plan, once');
  assert.deepStrictEqual(onlyCriteria.map((t) => t.stage), ['backlog'], 'only changed criteria → backlog, once');
  assert.match(onlyCriteria[0].when, /no new feature/);
  for (const { rel, text } of docs) {
    // a place that routes a new feature straight to /backlog, or a criteria-only change to /tech-plan
    const next = '(→|->|next:?|goes to|go to|run|runs) /?';
    for (const w of windows(text, new RegExp('(?<!\\bno )\\bnew feature\\b[^.|;]{0,80}?' + next + '(backlog|build)\\b'), 0)) {
      if (!w.includes('tech-plan')) problems.push(rel + ': a new feature routed past /tech-plan: "' + w + '"');
    }
    const criteria = '\\b(only (the |changed |the changed )?criteria|criteria only|only criteria / evals)\\b';
    for (const w of windows(text, new RegExp(criteria + '[^.|;]{0,80}?' + next + 'tech-plan\\b'), 0)) {
      problems.push(rel + ': a criteria-only change routed to /tech-plan: "' + w + '"');
    }
  }

  // 3. stack & architecture gate on create and on every stack / component change
  assert.ok(bp.stages['tech-plan'].gates.stack.when.startsWith('create, and every stack / component change'));
  const wording = 'on create and on every stack / component change';
  for (const rel of ['AGENTS.md', skillFile('tech-plan')]) {
    assert.ok(norm(readRepo(rel)).includes(wording), rel + ' states: ' + wording);
  }
  for (const { rel, text } of docs) {
    if (text.includes('stack / component change') && !text.includes(wording)) {
      problems.push(rel + ': speaks of a "stack / component change" without "' + wording + '"');
    }
    for (const w of windows(text, /(stack|architecture) gate[^.|]{0,40}\b(only on create|once|first time only)\b/, 40)) {
      problems.push(rel + ': another version of when the stack gate is asked: "' + w + '"');
    }
  }

  // 4. no Recommended option at the verify round limit
  assert.strictEqual(bp.stages.verify.gates['round-limit'].recommended, false);
  assert.ok(norm(readRepo(skillFile('verify'))).includes('n ≥ max → ask, no recommended option'), 'verify skill: no Recommended at the round limit');
  const questions = windows(norm(readRepo('AGENTS.md')), /questions\./, 400)[0] || '';
  assert.match(questions, /except[^.]*round-limit gate \(\/tech-review, \/verify\)/, 'AGENTS.md lists the round-limit gate among the unprompted decisions');
  for (const { rel, text } of docs) {
    // the three round-limit options of verify, in any order, none tagged Recommended
    const options = /(keep fixing|continue the fixes)[^.|]{0,80}accept with known issues|accept with known issues[^.|]{0,80}(keep fixing|continue the fixes)/;
    for (const w of windows(text, options, 30)) {
      if (/\(recommended\)/.test(w)) problems.push(rel + ': a Recommended option at the verify round limit: "' + w + '"');
    }
  }

  // 5. three hard gates — the board question is a mandatory question, not a gate
  const hard = Object.values(bp.stages).flatMap((s) => Object.entries(s.gates).filter(([, g]) => g.hard).map(([name]) => name));
  assert.deepStrictEqual(hard.sort(), ['deploy', 'product', 'stack']);
  assert.strictEqual(bp.stages.backlog.gates['board-location'].hard, false);
  for (const rel of ['AGENTS.md', skillFile('backlog')]) {
    assert.match(norm(readRepo(rel)), /mandatory question, not a (hard )?gate/, rel + ': the board question is not a gate');
  }
  for (const { rel, text } of docs) {
    for (const m of text.matchAll(/\b(\w+) hard gates\b/g)) {
      if (['two', 'four', 'five', '2', '4', '5'].includes(m[1])) problems.push(rel + ': "' + m[0] + '"');
    }
    for (const w of windows(text, /board (location|question)[^.|]{0,60}hard gate|hard gate[^.|]{0,30}board (location|question)/, 0)) {
      if (!/not a (hard )?gate/.test(w)) problems.push(rel + ': the board question called a hard gate: "' + w + '"');
    }
  }

  assert.deepStrictEqual(problems, [], 'a second version of a decided disagreement');
});

test('F1 e2e check and guard follow the blueprint file of the project', () => {
  const dir = makeProject({ stage: 'building' });
  const file = path.join(dir, 'blueprint.json');
  const stageCount = Object.keys(blueprint().stages).length;

  // the shipped blueprint is sound; a stage command with no entry condition starts
  const ok = runFactory(['check', file], { cwd: dir });
  assert.strictEqual(ok.status, 0, ok.stdout + ok.stderr);
  assert.strictEqual(ok.stdout, file + ': ok — ' + stageCount + ' stages\n');
  const allowed = runHook('guard', typed(dir, 'brief'));
  assert.deepStrictEqual([allowed.status, allowed.stdout], [0, ''], allowed.stderr);

  // a transition to a stage that does not exist: listed, exit 1
  const bp = JSON.parse(fs.readFileSync(file, 'utf8'));
  bp.stages.build.to.push({ stage: 'ship-it', when: 'never', check: 'machine' });
  bp.stages.orphan = { skill: 'orphan', guarded: true, requires: [], gates: {}, to: [] };
  fs.writeFileSync(file, JSON.stringify(bp, null, 2));
  const bad = runFactory(['check', file], { cwd: dir });
  assert.strictEqual(bad.status, 1);
  assert.deepStrictEqual(lines(bad.stdout), [
    'build: transition to unknown stage "ship-it"',
    'orphan: stage without a transition',
    'orphan: stage unreachable from the start',
  ]);

  // the file cut in half: every stage command is blocked through the real hook entry, the block is journaled
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').slice(0, 200));
  const broken = runFactory(['check', file], { cwd: dir });
  assert.strictEqual(broken.status, 1);
  assert.ok(broken.stderr.replace(/^\S+:\d+: /, "").startsWith('blueprint error: ' + file + ': '), broken.stderr);
  const blocked = runHook('guard', typed(dir, 'brief'));
  assert.strictEqual(blocked.json.decision, 'block');
  assert.ok(blocked.json.reason.startsWith('brief blocked: blueprint error: ' + file + ': '), blocked.json.reason);
  assert.ok(blocked.json.reason.endsWith('Allowed now: board, architecture, discovery, factory-upgrade, factory-remove'), blocked.json.reason);
  const direct = runHook('guard', skillCall(dir, 'deploy'), { direct: true });
  assert.strictEqual(direct.json.hookSpecificOutput.permissionDecision, 'deny');
  const blocks = readJournal(dir).filter((l) => l.event === 'block');
  assert.deepStrictEqual(blocks.map((l) => l.reason.split(' blocked: ')[0]), ['brief', 'deploy']);

  // repaired: the command starts again
  fs.copyFileSync(blueprintPath, file);
  const again = runHook('guard', typed(dir, 'brief'));
  assert.deepStrictEqual([again.status, again.stdout], [0, ''], again.stderr);
});

test('T31 no /auto is left: no skill, no blueprint `auto` key or `/auto` entry, no mention in docs and skills', () => {
  assert.ok(!fs.existsSync(repoPath('.claude/skills/auto')), 'the folder .claude/skills/auto is gone');
  const bp = blueprint();
  const autoKeys = [];
  (function walk(value, at) {
    if (!value || typeof value !== 'object') return;
    for (const [key, v] of Object.entries(value)) {
      const here = Array.isArray(value) ? at + '[' + key + ']' : (at ? at + '.' : '') + key;
      if (!Array.isArray(value) && key === 'auto') autoKeys.push(here);
      walk(v, here);
    }
  })(bp, '');
  assert.deepStrictEqual(autoKeys, [], '`auto` keys in blueprint.json');
  const autoEntries = (bp.entries || []).map((e) => e.command).filter((c) => /^\/auto\b/.test(String(c)));
  assert.deepStrictEqual(autoEntries, [], '`/auto` entries in blueprint.json');
  const mentions = [];
  for (const rel of docFiles().concat(['blueprint.json'])) {
    readRepo(rel).split('\n').forEach((line, i) => {
      if (/\/auto\b/.test(line)) mentions.push(rel + ':' + (i + 1));
    });
  }
  assert.deepStrictEqual(mentions, [], 'mentions of `/auto`');
});

test('F1.8 `next <stage>` prints that stage\'s blueprint transitions, one line each: the command and its condition', () => {
  const bp = blueprint();
  for (const name of ['tech-plan', 'verify', 'operate']) {
    const r = runFactory(['next', name], { cwd: tempDir() }); // no specs/README.md needed
    assert.strictEqual(r.status, 0, name + ': ' + r.stderr);
    const want = bp.stages[name].to.map((t) => (t.stage ? '/sf:' + t.stage : '— (end)') + ' — ' + t.when);
    assert.deepStrictEqual(r.stdout.trimEnd().split('\n'), want, name);
  }
  // a stage with no transition prints nothing and still exits 0; a stage without a command target says `(end)`
  const file = path.join(tempDir(), 'blueprint.json');
  fs.writeFileSync(file, JSON.stringify({ start: 'a', stages: { a: { to: [{ stage: 'b', when: 'x' }, { when: 'done' }] }, b: { to: [] } } }));
  assert.deepStrictEqual(runFactory(['next', 'a', file]).stdout, '/sf:b — x\n— (end) — done\n');
  const empty = runFactory(['next', 'b', file]);
  assert.deepStrictEqual([empty.status, empty.stdout], [0, '']);
});

test('F1.8 `next` names an unknown stage, an unreadable blueprint or a missing argument and exits 1', () => {
  const unknown = runFactory(['next', 'nope']);
  assert.strictEqual(unknown.status, 1);
  assert.match(unknown.stderr, /unknown stage: nope/);
  assert.strictEqual(unknown.stdout, '');
  const file = path.join(tempDir(), 'blueprint.json');
  fs.writeFileSync(file, '{ not json');
  const broken = runFactory(['next', 'brief', file]);
  assert.strictEqual(broken.status, 1);
  assert.match(broken.stderr, /blueprint error: .*blueprint\.json/);
  const none = runFactory(['next']);
  assert.strictEqual(none.status, 1);
  assert.match(none.stderr, /usage: factory\.mjs next <stage>/);
});

test('F1.9 inside a project `next` marks `▶` each transition whose machine `requires` all hold, and no other line', () => {
  const file = path.join(tempDir(), 'blueprint.json');
  fs.writeFileSync(file, JSON.stringify({ start: 'a', stages: { a: { to: [
    { stage: 'b', when: 'at idea', requires: [{ predicate: 'stage_in', stages: ['idea'] }] },
    { stage: 'c', when: 'at building', requires: [{ predicate: 'stage_in', stages: ['building'] }] },
    { stage: 'b', when: 'both', requires: [{ predicate: 'stage_in', stages: ['idea'] },
      { predicate: 'artifact_status', artifact: 'PRODUCT.md', in: ['confirmed'] }] },
    { stage: 'c', when: 'no condition' },
  ] }, b: { to: [] }, c: { to: [] } } }));
  const dir = makeProject({ stage: 'idea' });
  assert.strictEqual(runFactory(['next', 'a', file], { cwd: dir }).stdout,
    '▶ /sf:b — at idea\n/sf:c — at building\n/sf:b — both\n/sf:c — no condition\n');
  const confirmed = makeProject({ stage: 'idea', statuses: { 'PRODUCT.md': 'confirmed' } });
  assert.strictEqual(runFactory(['next', 'a', file], { cwd: confirmed }).stdout,
    '▶ /sf:b — at idea\n/sf:c — at building\n▶ /sf:b — both\n/sf:c — no condition\n');
  // outside a project nothing is evaluated: the F1.8 output, unmarked
  assert.strictEqual(runFactory(['next', 'a', file], { cwd: tempDir() }).stdout, '/sf:b — at idea\n/sf:c — at building\n/sf:b — both\n/sf:c — no condition\n');
});

test('F1.9 the real blueprint marks the build route: an unticked task → `/build`, every task ticked → `/verify`', () => {
  const statuses = { 'tech-overview.md': 'confirmed', 'tasks.md': 'confirmed' };
  const marked = (dir) => runFactory(['next', 'build'], { cwd: dir }).stdout.split('\n').filter((l) => l.startsWith('▶ '));
  const open = makeProject({ stage: 'building', statuses, files: { 'specs/tasks.md': '- [x] T1 a\n- [ ] T2 b\n' } });
  assert.deepStrictEqual(marked(open).map((l) => l.split(' — ')[0]), ['▶ /sf:build']);
  const done = makeProject({ stage: 'building', statuses, files: { 'specs/tasks.md': '- [x] T1 a\n- [x] T2 b\n' } });
  assert.deepStrictEqual(marked(done).map((l) => l.split(' — ')[0]), ['▶ /sf:verify']);
  // a transition's `requires` must be a list: `check` names it
  const file = path.join(tempDir(), 'blueprint.json');
  fs.writeFileSync(file, JSON.stringify({ start: 'a', stages: { a: { to: [{ stage: 'a', when: 'x', requires: 'stage' }] } } }));
  const r = runFactory(['check', file]);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /a: to\[0\]: `requires` is not a list/);
});

/** README rows and stage line of a project, for the `status` tests. */
const readmeOf = (dir) => fs.readFileSync(path.join(dir, 'specs/README.md'), 'utf8');

test('F1.10 `status <artifact> <status> [<stage>]` sets that README row, and the stage line when given', () => {
  const dir = makeProject({ stage: 'briefed', statuses: { 'PRODUCT.md': 'confirmed' } });
  const before = readmeOf(dir);
  const r = runFactory(['status', 'tech-overview.md', 'draft'], { cwd: dir });
  assert.strictEqual(r.status, 0, r.stderr);
  const after = readmeOf(dir);
  assert.match(after, /^\| \[tech-overview\.md\]\(tech-overview\.md\) \| — \| draft \|$/m);
  // only that row changed
  const diff = after.split('\n').filter((l, i) => l !== before.split('\n')[i]);
  assert.deepStrictEqual(diff, ['| [tech-overview.md](tech-overview.md) | — | draft |']);
  const s = runFactory(['status', 'tech-overview.md', 'confirmed', 'tech-approved'], { cwd: dir });
  assert.strictEqual(s.status, 0, s.stderr);
  assert.match(readmeOf(dir), /^idea → briefed → tech-planned → \*\*tech-approved\*\* → tasked/m);
  assert.match(readmeOf(dir), /\| \[tech-overview\.md\]\(tech-overview\.md\) \| — \| confirmed \|/);
  // the stage change is journaled at once (F4.1)
  assert.deepStrictEqual(readJournal(dir).filter((l) => l.to).map((l) => l.to).slice(-1), ['tech-approved']);
});

test('F1.10 `status` with an unknown artifact, status word or stage, or outside a project, writes nothing and exits 1', () => {
  const dir = makeProject({ stage: 'briefed' });
  const before = readmeOf(dir);
  for (const [args, re] of [
    [['nope.md', 'draft'], /unknown artifact: nope\.md/],
    [['PRODUCT.md', 'done'], /unknown status: done \(statuses: —, draft, confirmed, skipped, outdated\)/],
    [['PRODUCT.md', 'draft', 'shipped'], /unknown stage: shipped/],
    [['PRODUCT.md'], /usage: factory\.mjs status <artifact> <status> \[<stage>\]/],
  ]) {
    const r = runFactory(['status', ...args], { cwd: dir });
    assert.strictEqual(r.status, 1, args.join(' '));
    assert.match(r.stderr, re);
    assert.strictEqual(readmeOf(dir), before, 'README unchanged: ' + args.join(' '));
  }
  const outside = runFactory(['status', 'PRODUCT.md', 'draft'], { cwd: tempDir() });
  assert.strictEqual(outside.status, 1);
  assert.match(outside.stderr, /not a factory project/);
});

test('F1.11 `check` inside a project lists long lines, mojibake, invalid UTF-8 and line budgets of specs/*.md, exit 1', () => {
  const long = 'x'.repeat(161);
  const dir = makeProject({ stage: 'briefed', files: {
    'specs/PRODUCT.md': '# P\n\n' + long + '\n- F1.1 at least â¥ 3\n- broken � char\n',
    'specs/IDEA.md': Array.from({ length: 31 }, (_, i) => 'line ' + i).join('\n') + '\n',
    'specs/tasks.md': Array.from({ length: 40 }, (_, i) => '- [ ] T' + i).join('\n') + '\n', // a budget in tasks: not lines
    'specs/sources/idea.md': long + '\n', // sources are the user's originals: never linted
  } });
  fs.writeFileSync(path.join(dir, 'specs/BUSINESS.md'), Buffer.from([0x23, 0x20, 0xff, 0xfe, 0x0a]));
  const r = runFactory(['check'], { cwd: dir });
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.match(lines[0], /blueprint\.json \(project\): ok — \d+ stages$/);
  assert.deepStrictEqual(lines.slice(1), [
    'specs/BUSINESS.md: not valid UTF-8',
    'specs/IDEA.md: 31 lines (budget 30, FACTORY.md)',
    'specs/PRODUCT.md:3: 161 chars (max 160)',
    'specs/PRODUCT.md:4: mojibake "â¥"',
    'specs/PRODUCT.md:5: mojibake "�"',
  ]);
  assert.match(r.stderr, /5 finding\(s\) in specs/);
  // a clean project passes; with a blueprint argument only the blueprint is checked (F1.5)
  const clean = makeProject({ stage: 'briefed', files: { 'specs/PRODUCT.md': '# P\n- ≥ 3 — ok “quotes” é\n' } });
  const ok = runFactory(['check'], { cwd: clean });
  assert.strictEqual(ok.status, 0, ok.stdout + ok.stderr);
  assert.strictEqual(runFactory(['check', blueprintPath], { cwd: dir }).status, 0);
});

test('F1.5 check lints the scorers: schema, stages of the blueprint, a rubric, labels on both sides of passingScore, unique names', async () => {
  const { checkScorers } = await import(require('node:url').pathToFileURL(path.join(REPO, 'runtime/factory/project.mjs')).href);
  const bp = blueprint();
  assert.deepStrictEqual(checkScorers(path.join(REPO, 'scorers'), bp), [], 'the shipped scorers are clean');
  assert.ok(fs.readdirSync(path.join(REPO, 'scorers')).length >= 3, 'scorers ship with the factory');
  const dir = tempDir();
  const meta = { name: 'A', stages: ['build'], labels: [{ value: 'ok', score: 1, description: 'd' },
    { value: 'bad', score: 0, description: 'd' }], passingScore: 0.8 };
  const put = (slug, text) => {
    fs.mkdirSync(path.join(dir, slug), { recursive: true });
    fs.writeFileSync(path.join(dir, slug, 'scorer.md'), text);
  };
  const scorer = (m, body = '# Rubric\n\n1. Judge.\n') => '---\n' + JSON.stringify(m, null, 2) + '\n---\n' + body;
  put('a-good', scorer(meta));
  put('b-dup', scorer(meta));
  put('c-stage', scorer({ ...meta, name: 'C', stages: ['nope'] }));
  put('d-side', scorer({ ...meta, name: 'D', passingScore: 0 }));
  put('e-body', scorer({ ...meta, name: 'E' }, '  \n'));
  put('f-both', scorer({ ...meta, name: 'F', scopeMode: 'task' }));
  put('g-fence', '{"name": "G"}\n');
  put('h-range', scorer({ ...meta, name: 'H', passingScore: 2 }));
  assert.deepStrictEqual(checkScorers(dir, bp), [
    'scorers/b-dup/scorer.md: name "A" is also in scorers/a-good/scorer.md',
    'scorers/c-stage/scorer.md: unknown stage "nope"',
    'scorers/d-side/scorer.md: needs a label at or above passingScore 0 and one below it',
    'scorers/e-body/scorer.md: empty rubric',
    'scorers/f-both/scorer.md: schema $: matches 2 of the oneOf choices, needs 1',
    'scorers/g-fence/scorer.md: no `---` frontmatter fences',
    'scorers/h-range/scorer.md: schema $.passingScore: above 1',
  ]);
});

test('F1.11 a project blueprint written before `when` (gate `open_when`) passes check, and the specs lint still runs', () => {
  const old = blueprint();
  for (const stage of Object.values(old.stages)) {
    for (const gate of Object.values(stage.gates)) {
      gate.open_when = gate.when;
      delete gate.when;
    }
  }
  const dir = makeProject({ stage: 'briefed', blueprint: old, files: { 'specs/PRODUCT.md': '# P\n\n' + 'x'.repeat(161) + '\n' } });
  const r = runFactory(['check'], { cwd: dir });
  assert.deepStrictEqual(r.stdout.trimEnd().split('\n').slice(1), ['specs/PRODUCT.md:3: 161 chars (max 160)'], r.stdout + r.stderr);
  assert.match(r.stdout, /blueprint\.json \(project\): ok — \d+ stages/);
  const gates = runFactory(['gates', 'brief', path.join(dir, 'blueprint.json')]);
  assert.ok(gates.stdout.includes('product · hard — PRODUCT.md written'), gates.stdout + gates.stderr);
});
