'use strict';
// F5 — delivery and migration (specs/PRODUCT.md → F5.1–F5.7).
// F5.1 reads the repo's real template files and runs the copy steps of the factory-start skill
// against a throw-away factory repo; F5.2–F5.6 and the e2e run `factory.mjs install | migrate`
// as a subprocess in temp projects (helpers.cjs) — never against this repo's settings or journal.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { REPO, HOOKS_DIR, WRAPPER, v2Settings, tempDir, makeProject, loadEvent, runHook, runFactory, readJournal, repoPath } = require('./helpers.cjs');

const readRepo = (rel) => (rel === SETTINGS ? v2Settings : String)(fs.readFileSync(repoPath(rel), 'utf8'));
const HOOKS_REL = '.claude/hooks/';
// the whole hook runtime: the entry, its sh wrapper and the entry's modules in factory/
const HOOK_FILES = ['factory.mjs', 'factory.sh',
  ...fs.readdirSync(path.join(HOOKS_DIR, 'factory')).filter((f) => f.endsWith('.mjs')).sort().map((f) => 'factory/' + f)];
const RUNTIME = ['blueprint.json', ...HOOK_FILES.map((name) => HOOKS_REL + name)];
/** Path of a shipped file: the hook runtime comes from HOOKS_DIR (the runtime under test), the rest from the repo. */
const shippedPath = (rel) => (rel === HOOKS_REL + 'factory.sh' ? WRAPPER
  : rel.startsWith(HOOKS_REL) ? path.join(HOOKS_DIR, rel.slice(HOOKS_REL.length)) : repoPath(rel));
const readShipped = (rel) => (rel === SETTINGS ? v2Settings : String)(fs.readFileSync(shippedPath(rel), 'utf8'));
const SETTINGS = '.claude/settings.json';
const JOURNAL = 'specs/journal.jsonl';
const HOOK_COMMAND = '"$CLAUDE_PROJECT_DIR"/.claude/hooks/factory.sh';
const JOURNAL_DENY = 'Edit(/specs/journal.jsonl)';
const JOURNAL_DENY_OLD = 'Edit(./specs/journal.jsonl)';
// event, matcher (null = none), mode — tech-overview → Components, `hook` modes
const FACTORY_ENTRIES = [
  ['UserPromptExpansion', null, 'guard'], ['PreToolUse', 'Skill', 'guard'], ['PreToolUse', 'Bash', 'bash'],
  ['PostToolUse', 'AskUserQuestion|Edit|Write', 'note'], ['Stop', null, 'note'], ['SessionStart', null, 'note'],
  ['SubagentStop', null, 'note'],
].map(([event, matcher, mode]) => JSON.stringify([event, matcher, HOOK_COMMAND + ' ' + mode])).sort();
const ADDED_ALL = 'added hook UserPromptExpansion, hook PreToolUse Skill, hook PreToolUse Bash, hook PostToolUse, hook Stop, '
  + 'hook SessionStart, hook SubagentStop, deny ' + JOURNAL_DENY;

const isFactoryCommand = (c) => c === HOOK_COMMAND || [' guard', ' bash', ' note'].some((m) => c === HOOK_COMMAND + m);

/** Hook handlers of a settings object as sorted JSON strings: factory entries [event, matcher, command],
 * the project's own [event, matcher, whole handler]. */
function hookEntries(settings) {
  const factory = [];
  const own = [];
  for (const [event, groups] of Object.entries((settings && settings.hooks) || {})) {
    for (const group of groups) {
      const matcher = group.matcher === undefined ? null : group.matcher;
      for (const handler of group.hooks || []) {
        if (isFactoryCommand(handler.command)) factory.push(JSON.stringify([event, matcher, handler.command]));
        else own.push(JSON.stringify([event, matcher, handler]));
      }
    }
  }
  return { factory: factory.sort(), own: own.sort() };
}

function write(dir, rel, text) {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** {relative path: content} of every file under dir, `.git` left out. */
function snapshot(dir, rel = '') {
  const out = {};
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const child = rel ? rel + '/' + entry.name : entry.name;
    if (entry.name === '.git') continue;
    if (entry.isDirectory()) Object.assign(out, snapshot(dir, child));
    else out[child] = fs.readFileSync(path.join(dir, child), 'utf8');
  }
  return out;
}

function sh(script, { cwd, env, input } = {}) {
  return spawnSync('sh', ['-c', script], { cwd, env: { ...process.env, ...env }, input, encoding: 'utf8' });
}

function gitCommit(dir) {
  const r = sh('git init -q && git add -A && git -c user.name=test -c user.email=test@example.invalid -c commit.gpgsign=false '
    + 'commit -q -m init', { cwd: dir });
  assert.strictEqual(r.status, 0, r.stderr);
}

const gitHead = (dir) => spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();

/** What `factory-upgrade` step 3 adds to a project without them: the blueprint and the hook runtime. */
function deliverRuntime(dir) {
  fs.mkdirSync(path.join(dir, HOOKS_REL, 'factory'), { recursive: true });
  for (const rel of RUNTIME) fs.copyFileSync(shippedPath(rel), path.join(dir, rel)); // keeps the file mode
}

/** A project of an older factory: specs at `stage`, code, no blueprint, no runtime, one commit. */
function oldProject(stage, extra = {}) {
  const dir = makeProject({
    stage,
    blueprint: false,
    statuses: { 'PRODUCT.md': 'confirmed', 'tech-overview.md': 'confirmed', 'tasks.md': 'confirmed' },
    files: { 'specs/PRODUCT.md': true, 'specs/tech-overview.md': true, 'src/app.js': 'console.log("app");\n',
      'AGENTS.md': '# AGENTS.md\n\n- Test: npm test\n', ...extra },
  });
  gitCommit(dir);
  return dir;
}

const typed = (dir, command) => loadEvent('user_prompt_expansion', { cwd: dir, command_name: command, prompt: '/' + command });

/** ```bash blocks of the factory-start skill between the `## 4.` heading and the next `## ` one. */
function scaffoldBlocks() {
  const text = readRepo('specs/templates/factory-start/SKILL.md');
  const from = text.indexOf('\n## 4. Scaffold');
  assert.ok(from >= 0, 'factory-start has `## 4. Scaffold`');
  const part = text.slice(from, text.indexOf('\n## ', from + 1));
  return [...part.matchAll(/```bash\n([\s\S]*?)```/g)].map((m) => m[1]);
}

test('F5.1 factory-start gives a new project the blueprint, the runtime and its hook registration; tests/ stays behind', () => {
  // the template (this repo) holds the three runtime files and registers the hook entries + the journal deny
  for (const rel of RUNTIME) assert.ok(fs.statSync(shippedPath(rel)).size > 0, rel + ' is in the template');
  const settings = JSON.parse(readRepo(SETTINGS));
  assert.deepStrictEqual(hookEntries(settings).factory, FACTORY_ENTRIES, 'settings.json registers factory.sh guard | bash | note');
  assert.ok(settings.permissions.deny.includes(JOURNAL_DENY), 'settings.json denies edits of the journal');
  assert.strictEqual(spawnSync('sh', ['-n', WRAPPER]).status, 0, 'factory.sh parses');

  // the skill's own copy steps, run against a throw-away factory repo that holds the template's real files
  const factory = tempDir();
  for (const rel of [...RUNTIME, SETTINGS]) write(factory, rel, readShipped(rel));
  write(factory, 'FACTORY.md', '# Factory\n');
  write(factory, 'README.md', '# spec-factory\n');
  write(factory, 'specs/README.md', '# template\n');
  write(factory, JOURNAL, '{"event":"transition","to":"building"}\n');
  write(factory, 'specs/templates/factory-start/SKILL.md', 'start\n');
  write(factory, 'specs/templates/factory-upgrade/SKILL.md', 'upgrade\n');
  write(factory, 'tests/f1.test.cjs', '// factory test\n');
  write(factory, 'tests/helpers.cjs', '// factory helper\n');
  gitCommit(factory);
  const shipped = Object.fromEntries([...RUNTIME, SETTINGS].map((rel) => [rel, readShipped(rel)]));
  const notCopied = ['tests/f1.test.cjs', 'tests/helpers.cjs', JOURNAL, 'specs/templates/factory-start/SKILL.md',
    'specs/templates/factory-upgrade/SKILL.md'];
  // the skill's bash blocks, picked by what they do — not by their position in the section
  const blocks = scaffoldBlocks();
  const pick = (what, ...has) => {
    const found = blocks.filter((b) => has.every((s) => b.includes(s)));
    assert.strictEqual(found.length, 1, 'scaffold: one bash block for ' + what + ', got ' + found.length);
    return found[0];
  };
  const newFolder = pick('a new folder', 'git archive', 'mkdir -p <project>');
  const unpack = pick('an existing folder, unpack', 'git archive', 'mktemp -d');
  const copy = pick('an existing folder, copy', 'rsync', 'factory.mjs install');

  // new folder
  const fresh = path.join(tempDir(), 'my-app');
  const a = sh(newFolder.split('<project>').join(fresh), { cwd: path.dirname(fresh), env: { FACTORY_DIR: factory } });
  assert.strictEqual(a.status, 0, a.stderr);
  const got = snapshot(fresh);
  for (const rel of Object.keys(shipped)) assert.strictEqual(got[rel], shipped[rel], 'new folder: ' + rel + ' copied as committed');
  for (const rel of notCopied) assert.ok(!(rel in got), 'new folder: ' + rel + ' is not copied');
  assert.ok(!fs.existsSync(path.join(fresh, 'tests')), 'new folder: no tests/ folder');
  assert.ok('specs/README.md' in got && 'FACTORY.md' in got, 'new folder: the rest of the template is there');

  // existing folder: the project's files stay, the runtime is added, the factory's tests/ is not
  const existing = tempDir();
  write(existing, 'README.md', '# mine\n');
  write(existing, 'src/main.js', '// mine\n');
  write(existing, 'tests/own.test.js', '// my test\n');
  const b = sh([unpack, copy].join('\n').split('<project>').join(existing), { cwd: existing, env: { FACTORY_DIR: factory } });
  assert.strictEqual(b.status, 0, b.stderr);
  assert.ok(b.stdout.includes(path.join(existing, SETTINGS) + ': no change'), 'install after the copy: no change — ' + b.stdout + b.stderr);
  const merged = snapshot(existing);
  for (const rel of Object.keys(shipped)) assert.strictEqual(merged[rel], shipped[rel], 'existing folder: ' + rel + ' copied as committed');
  for (const rel of notCopied) assert.ok(!(rel in merged), 'existing folder: ' + rel + ' is not copied');
  assert.deepStrictEqual(fs.readdirSync(path.join(existing, 'tests')), ['own.test.js'], 'existing folder: only the project\'s own tests');
  assert.strictEqual(merged['README.md'], '# mine\n');
  assert.strictEqual(merged['src/main.js'], '// mine\n');

  // existing folder with a settings.json of its own: the file stays, install adds the factory entries to it
  const own = { hooks: { Stop: [{ hooks: [{ type: 'command', command: './scripts/lint.sh' }] }] }, permissions: { allow: ['Bash(npm test:*)'] } };
  const settled = tempDir();
  write(settled, SETTINGS, JSON.stringify(own, null, 2) + '\n');
  write(settled, 'src/main.js', '// mine\n');
  const c = sh([unpack, copy].join('\n').split('<project>').join(settled), { cwd: settled, env: { FACTORY_DIR: factory } });
  assert.strictEqual(c.status, 0, c.stderr);
  assert.ok(c.stdout.split('\n').includes(path.join(settled, SETTINGS) + ': ' + ADDED_ALL), 'install after the copy: added — ' + c.stdout + c.stderr);
  const kept = snapshot(settled);
  for (const rel of RUNTIME) assert.strictEqual(kept[rel], shipped[rel], 'own settings: ' + rel + ' copied as committed');
  const mergedSettings = JSON.parse(kept[SETTINGS]);
  assert.deepStrictEqual(hookEntries(mergedSettings).factory, FACTORY_ENTRIES, 'own settings: the factory entries are added');
  assert.deepStrictEqual(hookEntries(mergedSettings).own, hookEntries(own).own, 'own settings: the project\'s hook stays');
  assert.deepStrictEqual(mergedSettings.permissions, { allow: ['Bash(npm test:*)'], deny: [JOURNAL_DENY] });
  assert.strictEqual(kept['src/main.js'], '// mine\n');
});

test('F5.2 upgrade of a project without a blueprint adds blueprint + runtime and starts a journal at its stage; no spec or code changes', () => {
  // the upgrade skill owns the blueprint and the hooks, and runs install then migrate
  const skill = readRepo('specs/templates/factory-upgrade/SKILL.md');
  const owned = skill.split('\n').find((l) => l.startsWith('|') && l.includes('| factory |'));
  assert.ok(owned && owned.includes('`blueprint.json`') && owned.includes('`.claude/hooks/**`'), 'factory-owned: ' + owned);
  // its bash blocks, picked by content: step 1 unpacks the factory commit into `$T`, step 5 runs install + migrate
  const bash = [...skill.matchAll(/```bash\n([\s\S]*?)```/g)].map((m) => m[1]);
  const pick = (what, ...has) => {
    const found = bash.filter((b) => has.every((s) => b.includes(s)));
    assert.strictEqual(found.length, 1, 'factory-upgrade: one bash block for ' + what + ', got ' + found.length);
    return found[0];
  };
  const unpack = pick('the factory commit', 'git archive', 'mktemp -d');
  const runtime = pick('install + migrate', 'node .claude/hooks/factory.mjs install && node .claude/hooks/factory.mjs migrate');

  // a throw-away factory repo with an `origin`, holding the real blueprint, runtime and settings + a journal of its own
  const origin = tempDir();
  for (const rel of RUNTIME) write(origin, rel, readShipped(rel));
  write(origin, SETTINGS, readRepo(SETTINGS));
  write(origin, 'FACTORY.md', '# Factory\n');
  write(origin, JOURNAL, '{"event":"transition","to":"operating"}\n');
  gitCommit(origin);
  const factory = path.join(tempDir(), 'factory');
  assert.strictEqual(sh('git clone -q "$ORIGIN" "$FACTORY"', { env: { ORIGIN: origin, FACTORY: factory } }).status, 0);

  const dir = oldProject('building');
  const before = snapshot(dir);
  assert.ok(!('blueprint.json' in before) && !(JOURNAL in before) && !(SETTINGS in before));

  // step 1, the skill's block: the commit of `origin` unpacked into `$T`, without the factory's journal
  const got = sh(unpack + '\nprintf %s "$T"', { cwd: dir, env: { FACTORY_DIR: factory } });
  assert.strictEqual(got.status, 0, got.stderr);
  const T = got.stdout;
  const template = snapshot(T);
  assert.ok(!(JOURNAL in template), 'the factory\'s journal is not part of the upgrade');
  for (const rel of [...RUNTIME, SETTINGS]) assert.ok(rel in template, rel + ' is in the unpacked factory commit');
  // steps 2–3 are prose (no bash block): "cur missing → add" for the factory-owned `blueprint.json` and
  // `.claude/hooks/**`, and `.claude/settings.json` "missing → add" — done here by the test, from `$T`
  const adds = Object.keys(template).filter((rel) => rel === 'blueprint.json' || rel.startsWith('.claude/hooks/') || rel === SETTINGS);
  for (const rel of adds) {
    assert.ok(!(rel in before), rel + ' is missing in the old project');
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.copyFileSync(path.join(T, rel), path.join(dir, rel));
  }
  // step 5, the skill's block, run in the project with the project's own copy of the runtime (`$T` still there: F8.1)
  const ran = sh(runtime, { cwd: dir, env: { T, PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH } });
  fs.rmSync(T, { recursive: true, force: true });
  assert.strictEqual(ran.status, 0, ran.stderr);
  assert.deepStrictEqual(ran.stdout.split('\n').slice(0, 2), [
    path.join(dir, SETTINGS) + ': no change', // the settings file the upgrade just added holds every factory entry
    JOURNAL + ': started at stage building · migrated approvals: product, stack',
  ], ran.stdout + ran.stderr);

  // the journal starts at the README stage
  const journal = readJournal(dir);
  assert.deepStrictEqual({ ...journal[0], ts: null }, { ts: null, event: 'transition', from: null, to: 'building', sha: gitHead(dir) });
  assert.match(journal[0].ts, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.strictEqual(journal.filter((l) => l.event === 'transition').length, 1);

  // added: blueprint, runtime, settings, journal, the manifest (F8.1) — every spec and code file is byte-identical
  const after = snapshot(dir);
  assert.deepStrictEqual(Object.keys(after).filter((f) => !(f in before)).sort(),
    [...RUNTIME, SETTINGS, JOURNAL, '.claude/factory-manifest.json'].sort());
  for (const [rel, text] of Object.entries(before)) assert.strictEqual(after[rel], text, rel + ' unchanged');
  assert.deepStrictEqual(hookEntries(JSON.parse(after[SETTINGS])).factory, FACTORY_ENTRIES);

  // a second upgrade keeps the journal as it is
  const again = runFactory(['migrate'], { cwd: dir });
  assert.deepStrictEqual([again.status, again.stdout], [0, JOURNAL + ': journal exists — no change\n']);
  assert.strictEqual(fs.readFileSync(path.join(dir, JOURNAL), 'utf8'), after[JOURNAL]);
});

test('F5.3 migrate records the hard gates the stage has passed as approvals marked `migrated`', () => {
  const passed = {
    idea: [], briefed: ['product'], 'tech-planned': ['product', 'stack'], building: ['product', 'stack'],
    verified: ['product', 'stack'], deployed: ['product', 'stack', 'deploy'], operating: ['product', 'stack', 'deploy'],
  };
  for (const [stage, gates] of Object.entries(passed)) {
    const dir = oldProject(stage);
    deliverRuntime(dir);
    const r = runFactory(['migrate'], { cwd: dir });
    assert.strictEqual(r.status, 0, stage + ': ' + r.stderr);
    assert.strictEqual(r.stdout, JOURNAL + ': started at stage ' + stage + ' · migrated approvals: ' + (gates.join(', ') || 'none') + '\n');
    const journal = readJournal(dir);
    const lines = journal.slice(1);
    assert.deepStrictEqual(lines.map((l) => [l.event, l.stage, l.gate]), gates.map((g) => ['migrated', stage, g]), stage);
    assert.ok(!journal.some((l) => l.event === 'approval'), stage + ': no line claims a user approval');
    // each approval is bound to what its gate approves: the PRODUCT file, the stack facts, the commit
    const bound = Object.fromEntries(lines.map((l) => [l.gate, l.bound]));
    if (gates.includes('product')) {
      const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'specs/PRODUCT.md'))).digest('hex');
      assert.strictEqual(bound.product, 'sha256:' + sha, stage);
    }
    if (gates.includes('stack')) assert.match(bound.stack, /^sha256:[0-9a-f]{64}$/, stage);
    if (gates.includes('deploy')) assert.strictEqual(bound.deploy, gitHead(dir), stage);
  }

  // a migrated approval opens what the gate guards: tech-plan needs `product`, backlog needs `stack`
  const dir = oldProject('building');
  deliverRuntime(dir);
  const blockedBefore = runHook('guard', typed(dir, 'backlog'));
  assert.ok(blockedBefore.json.reason.startsWith('backlog blocked: no approval of gate product'), blockedBefore.stdout);
  assert.ok(blockedBefore.json.reason.includes('; no approval of gate stack'), blockedBefore.stdout);
  fs.rmSync(path.join(dir, JOURNAL)); // the journal the blocked attempt started — migrate needs none
  assert.strictEqual(runFactory(['migrate'], { cwd: dir }).status, 0);
  for (const command of ['tech-plan', 'backlog']) {
    const r = runHook('guard', typed(dir, command));
    assert.deepStrictEqual([r.status, r.stdout], [0, ''], command + ': ' + r.stderr);
  }

  // a gate whose approved file is gone is not recorded: the user approves again
  const bare = makeProject({ stage: 'building', statuses: { 'tech-overview.md': 'confirmed' } });
  const r = runFactory(['migrate'], { cwd: bare });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(r.stdout.split('\n').slice(0, 2), [
    JOURNAL + ': started at stage building · migrated approvals: none',
    'not migrated, the user approves again: product (specs/PRODUCT.md is missing), stack (specs/tech-overview.md is missing)',
  ]);
  assert.deepStrictEqual(readJournal(bare).map((l) => l.event), ['transition']);
});

test('F5.4 install keeps the hooks and settings of the project and adds only the factory entries', () => {
  const dir = makeProject({ stage: 'building' });
  const own = {
    env: { NODE_ENV: 'test' },
    hooks: {
      Stop: [{ hooks: [{ type: 'command', command: './scripts/lint.sh', timeout: 60 }] }],
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo bash-audit' }] },
        { matcher: 'Edit|Write', hooks: [{ type: 'command', command: 'echo format' }] }],
      Notification: [{ hooks: [{ type: 'command', command: 'say done' }] }],
    },
    permissions: { allow: ['Bash(npm test:*)'], deny: ['Read(./.env)'] },
  };
  write(dir, SETTINGS, JSON.stringify(own, null, 2) + '\n');
  const r = runFactory(['install'], { cwd: dir });
  assert.deepStrictEqual([r.status, r.stdout], [0, path.join(dir, SETTINGS) + ': ' + ADDED_ALL + '\n'], r.stderr);
  const text = fs.readFileSync(path.join(dir, SETTINGS), 'utf8');
  const after = JSON.parse(text);

  // own entries: all there, unchanged, in their place
  assert.deepStrictEqual(hookEntries(after).own, hookEntries(own).own);
  assert.deepStrictEqual(after.hooks.Stop[0], own.hooks.Stop[0]);
  assert.deepStrictEqual(after.hooks.PreToolUse.slice(0, 2), own.hooks.PreToolUse);
  assert.deepStrictEqual(after.hooks.Notification, own.hooks.Notification);
  assert.deepStrictEqual(after.env, own.env);
  assert.deepStrictEqual(after.permissions.allow, own.permissions.allow);
  // added: the seven factory entries and the journal deny — nothing else
  assert.deepStrictEqual(hookEntries(after).factory, FACTORY_ENTRIES);
  assert.deepStrictEqual(after.permissions.deny, ['Read(./.env)', JOURNAL_DENY]);
  assert.deepStrictEqual(Object.keys(after).sort(), ['env', 'hooks', 'permissions']);
  assert.deepStrictEqual(Object.keys(after.hooks).sort(), ['Notification', 'PostToolUse', 'PreToolUse', 'SessionStart', 'Stop', 'SubagentStop',
    'UserPromptExpansion']);

  // a rerun adds nothing
  const again = runFactory(['install'], { cwd: dir });
  assert.deepStrictEqual([again.status, again.stdout], [0, path.join(dir, SETTINGS) + ': no change\n']);
  assert.strictEqual(fs.readFileSync(path.join(dir, SETTINGS), 'utf8'), text);
});

/** mulberry32: a seeded generator of floats in [0, 1). */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A settings file a project could have: own hooks on any event, sometimes old factory entries, own permissions. */
function randomSettings(rand) {
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const some = (list) => list.filter(() => rand() < 0.4);
  const events = ['UserPromptExpansion', 'PreToolUse', 'PostToolUse', 'Stop', 'SessionStart', 'Notification', 'PreCompact', 'SubagentStop'];
  const matchers = [undefined, undefined, 'Bash', 'Skill', 'Skill|Bash', 'Edit|Write', 'AskUserQuestion|Edit|Write', '*'];
  const ownCommands = ['echo hi', './scripts/lint.sh', '"$CLAUDE_PROJECT_DIR"/.claude/hooks/test-on-stop.sh',
    '"$CLAUDE_PROJECT_DIR"/.claude/hooks/my-factory.sh guard', 'npm run format -- --quiet', HOOK_COMMAND + ' --dry'];
  const factoryCommands = [HOOK_COMMAND, HOOK_COMMAND + ' guard', HOOK_COMMAND + ' bash', HOOK_COMMAND + ' note'];
  const settings = {};
  if (rand() < 0.3) settings.env = { CI: '1' };
  if (rand() < 0.3) settings.model = 'some-model';
  if (rand() < 0.85) {
    settings.hooks = {};
    const groups = Math.floor(rand() * 6);
    for (let g = 0; g < groups; g++) {
      const group = {};
      const matcher = pick(matchers);
      if (matcher !== undefined) group.matcher = matcher;
      group.hooks = [];
      const event = pick(events);
      // an earlier install leaves factory entries (any mode, or none) only on the events the factory registers
      const stale = events.indexOf(event) < 5;
      const handlers = 1 + Math.floor(rand() * 3);
      for (let h = 0; h < handlers; h++) {
        const handler = { type: 'command', command: stale && rand() < 0.25 ? pick(factoryCommands) : pick(ownCommands) };
        if (rand() < 0.3) handler.timeout = 1 + Math.floor(rand() * 300);
        group.hooks.push(handler);
      }
      (settings.hooks[event] = settings.hooks[event] || []).push(group);
    }
    const empty = pick(events);
    if (rand() < 0.2 && !settings.hooks[empty]) settings.hooks[empty] = [];
  }
  if (rand() < 0.7) {
    settings.permissions = {};
    if (rand() < 0.6) settings.permissions.allow = some(['Bash(npm test:*)', 'Read(./src/**)', 'WebFetch']);
    if (rand() < 0.7) settings.permissions.deny = some(['Read(./.env)', 'Bash(rm -rf:*)', JOURNAL_DENY_OLD, JOURNAL_DENY, 'Edit(/secrets/**)']);
    if (rand() < 0.3) settings.permissions.ask = some(['Bash(git push:*)', 'Edit(/specs/PRODUCT.md)']);
    if (rand() < 0.2) settings.permissions.defaultMode = 'acceptEdits';
  }
  return { settings, indent: pick([2, 4, '\t', 0]) };
}

test('F5.4 property install keeps every own hook and permission, adds the factory entries once, a rerun changes nothing', () => {
  const SEED = 20261204;
  const rand = prng(SEED);
  const dir = makeProject({ stage: 'building' });
  const file = path.join(dir, SETTINGS);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const notJournal = (rule) => rule !== JOURNAL_DENY && rule !== JOURNAL_DENY_OLD;
  for (let i = 0; i < 100; i++) {
    const { settings, indent } = randomSettings(rand);
    const input = JSON.stringify(settings, null, indent);
    try {
      fs.writeFileSync(file, input);
      const first = runFactory(['install'], { cwd: dir });
      assert.strictEqual(first.status, 0, first.stderr);
      const text = fs.readFileSync(file, 'utf8');
      const after = JSON.parse(text);
      // own hooks: every handler still on its event and matcher, none added
      assert.deepStrictEqual(hookEntries(after).own, hookEntries(settings).own, 'own hooks kept');
      // factory entries: exactly the six, once each
      assert.deepStrictEqual(hookEntries(after).factory, FACTORY_ENTRIES, 'factory entries once');
      // permissions: own rules kept in order, the journal deny once, the old form gone
      const was = settings.permissions || {};
      assert.deepStrictEqual(after.permissions.deny.filter(notJournal), (was.deny || []).filter(notJournal), 'own deny rules kept');
      assert.deepStrictEqual(after.permissions.deny.filter((r) => !notJournal(r)), [JOURNAL_DENY], 'journal deny once');
      for (const key of ['allow', 'ask', 'defaultMode']) assert.deepStrictEqual(after.permissions[key], was[key], 'permissions.' + key);
      // everything else: untouched
      for (const key of Object.keys(settings)) {
        if (key !== 'hooks' && key !== 'permissions') assert.deepStrictEqual(after[key], settings[key], key);
      }
      assert.deepStrictEqual(Object.keys(after).filter((k) => !(k in settings)).filter((k) => k !== 'hooks' && k !== 'permissions'), []);
      for (const event of Object.keys(settings.hooks || {})) assert.ok(event in after.hooks, 'event ' + event + ' kept');
      // rerun: no change, byte for byte
      const second = runFactory(['install'], { cwd: dir });
      assert.deepStrictEqual([second.status, second.stdout], [0, file + ': no change\n'], second.stderr);
      assert.strictEqual(fs.readFileSync(file, 'utf8'), text, 'rerun leaves the file as it is');
    } catch (e) {
      console.error('F5.4 property failed · seed ' + SEED + ' · input #' + i + ':\n' + input);
      throw e;
    }
  }
});

test('F5.5 install on a settings.json that is not valid JSON changes nothing, names the file and the error, exits 1', () => {
  const broken = ['{"hooks": {', '{"hooks": {"Stop": [],}}\n', '// my settings\n{"hooks": {}}\n', 'hooks: none\n',
    '{"permissions": {"deny": ["Read(./.env)"]}} trailing\n'];
  for (const text of broken) {
    const dir = makeProject({ stage: 'building' });
    const file = path.join(dir, SETTINGS);
    write(dir, SETTINGS, text);
    const before = snapshot(dir);
    const r = runFactory(['install'], { cwd: dir });
    assert.strictEqual(r.status, 1, JSON.stringify(text));
    assert.strictEqual(r.stdout, '');
    // the file and the parser's error with its position
    const m = /^\S+:\d+: install error: (.+?): (.+) — file left unchanged\n$/.exec(r.stderr);
    assert.ok(m, r.stderr);
    assert.strictEqual(m[1], file);
    assert.match(m[2], /line \d+ column \d+/, r.stderr);
    // nothing changed, nothing left behind
    assert.deepStrictEqual(snapshot(dir), before, JSON.stringify(text));
  }
});

test('F5.4 install never rewrites a settings.json holding a non-finite number: own hooks kept as they are, file and error named, exit 1', () => {
  const own = '"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "echo mine"}]}]}';
  const texts = ['{' + own + ', "x": 1e400}\n', '{' + own + ', "x": -1E+999}\n', '{' + own + ', "x": NaN}\n',
    '{' + own + ', "x": [Infinity]}\n', '{' + own + ', "x": {"y": -Infinity}}\n'];
  for (const text of texts) {
    const dir = makeProject({ stage: 'building' });
    const file = path.join(dir, SETTINGS);
    write(dir, SETTINGS, text);
    const before = snapshot(dir);
    const r = runFactory(['install'], { cwd: dir });
    assert.strictEqual(r.status, 1, JSON.stringify(text) + ' → ' + r.stdout + r.stderr.slice(0, 300));
    assert.strictEqual(r.stdout, '');
    const m = /^\S+:\d+: install error: (.+?): (.+) — file left unchanged\n$/.exec(r.stderr);
    assert.ok(m, r.stderr.slice(0, 300));
    assert.strictEqual(m[1], file);
    assert.match(m[2], /line 1 column \d+/, r.stderr);
    assert.deepStrictEqual(snapshot(dir), before, JSON.stringify(text));
    assert.strictEqual(fs.readFileSync(file, 'utf8'), text, 'own hooks untouched');
  }
});

test('F5.5 install on an empty, whitespace-only or too deeply nested settings.json changes nothing, names the file and the error, exits 1', () => {
  const deep = '['.repeat(200000) + ']'.repeat(200000);
  const broken = ['', ' ', '\n\n', ' \t\r\n', deep, '{"hooks": ' + deep + '}'];
  for (const text of broken) {
    const label = JSON.stringify(text.slice(0, 20));
    const dir = makeProject({ stage: 'building' });
    const file = path.join(dir, SETTINGS);
    write(dir, SETTINGS, text);
    const before = snapshot(dir);
    const r = runFactory(['install'], { cwd: dir });
    assert.strictEqual(r.status, 1, label + ' → ' + r.stdout + r.stderr.slice(0, 300));
    assert.strictEqual(r.stdout, '');
    assert.ok(!/RangeError|call stack|\n\s+at /.test(r.stderr), label + ': no traceback: ' + r.stderr.slice(0, 300));
    const m = /^\S+:\d+: install error: (.+?): (.+) — file left unchanged\n$/.exec(r.stderr);
    assert.ok(m, label + ': ' + r.stderr.slice(0, 300));
    assert.strictEqual(m[1], file);
    assert.match(m[2], /line \d+ column \d+/, label);
    assert.deepStrictEqual(snapshot(dir), before, label);
  }
});

test('F5.6 migrate on a README stage the blueprint does not know writes no journal, names the stage, exits 1', () => {
  for (const stage of ['shipped', 'reviewing']) {
    const dir = oldProject(stage);
    deliverRuntime(dir);
    const before = snapshot(dir);
    const r = runFactory(['migrate'], { cwd: dir });
    assert.strictEqual(r.status, 1, stage);
    assert.strictEqual(r.stdout, '');
    assert.ok(r.stderr.replace(/^\S+:\d+: /, "").startsWith('migrate error: stage "' + stage + '" of specs/README.md is unknown to the blueprint'), r.stderr);
    assert.ok(!fs.existsSync(path.join(dir, JOURNAL)), stage + ': no journal');
    assert.deepStrictEqual(snapshot(dir), before, stage + ': nothing written');
  }
  // the same project at a known stage migrates
  const ok = oldProject('verified');
  deliverRuntime(ok);
  assert.strictEqual(runFactory(['migrate'], { cwd: ok }).status, 0);
  assert.strictEqual(readJournal(ok)[0].to, 'verified');
});

test('F5 e2e an old project gets the runtime: install, migrate, then its registered hook guards stage commands', () => {
  const ownSettings = { hooks: { Stop: [{ hooks: [{ type: 'command', command: './scripts/lint.sh' }] }] }, permissions: { allow: ['Bash(npm test:*)'] } };
  const dir = oldProject('building', { [SETTINGS]: JSON.stringify(ownSettings, null, 2) + '\n' });
  deliverRuntime(dir);
  const before = snapshot(dir);
  const own = path.join(dir, '.claude', 'hooks', 'factory.mjs'); // the project's copy, as factory-upgrade runs it
  const node = (args) => spawnSync(process.execPath, [own, ...args], { cwd: dir, encoding: 'utf8' });

  const install = node(['install']);
  assert.deepStrictEqual([install.status, install.stdout], [0, path.join(dir, SETTINGS) + ': ' + ADDED_ALL + '\n'], install.stderr);
  const migrate = node(['migrate']);
  assert.deepStrictEqual([migrate.status, migrate.stdout],
    [0, JOURNAL + ': started at stage building · migrated approvals: product, stack\n'], migrate.stderr);

  // only settings.json and the journal were written; the project's own hook and permission are still there
  const after = snapshot(dir);
  const changed = Object.keys(after).filter((f) => after[f] !== before[f]).sort();
  assert.deepStrictEqual(changed, [SETTINGS, JOURNAL].sort());
  const settings = JSON.parse(after[SETTINGS]);
  assert.deepStrictEqual(settings.hooks.Stop[0], ownSettings.hooks.Stop[0]);
  assert.deepStrictEqual(settings.permissions, { allow: ['Bash(npm test:*)'], deny: [JOURNAL_DENY] });
  assert.deepStrictEqual(readJournal(dir).map((l) => [l.event, l.to || l.gate]),
    [['transition', 'building'], ['migrated', 'product'], ['migrated', 'stack']]);

  // the registered command, run the way Claude Code runs it: event JSON on stdin, $CLAUDE_PROJECT_DIR set
  const registered = settings.hooks.UserPromptExpansion[0].hooks[0].command;
  assert.strictEqual(registered, HOOK_COMMAND + ' guard');
  const hook = (command) => sh(registered, { cwd: dir, env: { CLAUDE_PROJECT_DIR: dir }, input: JSON.stringify(typed(dir, command)) });
  const backlog = hook('backlog'); // needs the stack approval — the migrated one counts
  assert.deepStrictEqual([backlog.status, backlog.stdout], [0, ''], backlog.stderr);
  const deploy = hook('deploy'); // not verified yet: blocked, with the reason and what is allowed
  assert.strictEqual(deploy.status, 0, deploy.stderr);
  const block = JSON.parse(deploy.stdout);
  assert.strictEqual(block.decision, 'block');
  assert.ok(block.reason.startsWith('deploy blocked: '), block.reason);
  assert.match(block.reason, /Allowed now: .*\bbacklog\b/);
  const blocks = readJournal(dir).filter((l) => l.event === 'block');
  assert.strictEqual(blocks.length, 1);
  assert.ok(blocks[0].reason.startsWith('deploy blocked: '), JSON.stringify(blocks[0]));

  // a rerun of both commands changes nothing
  const journalText = fs.readFileSync(path.join(dir, JOURNAL), 'utf8');
  assert.strictEqual(node(['install']).stdout, path.join(dir, SETTINGS) + ': no change\n');
  assert.strictEqual(node(['migrate']).stdout, JOURNAL + ': journal exists — no change\n');
  assert.strictEqual(fs.readFileSync(path.join(dir, JOURNAL), 'utf8'), journalText);
  assert.strictEqual(fs.readFileSync(path.join(dir, SETTINGS), 'utf8'), after[SETTINGS]);
});

test('F5.7 the factory subagents in .claude/agents/ ship with the project: valid agent files, owned by the factory', () => {
  const dir = repoPath('.claude/agents');
  const names = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  assert.deepStrictEqual(names, ['factory-eval-author.md', 'factory-plan-reviewer.md', 'factory-task-reviewer.md', 'factory-verifier.md']);
  const models = {};
  for (const file of names) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    const m = /^---\n([\s\S]*?)\n---\n([\s\S]+)$/.exec(text);
    assert.ok(m, file + ': frontmatter + body');
    const field = (k) => (new RegExp('^' + k + ':\\s*(.+)$', 'm').exec(m[1]) || [])[1];
    assert.strictEqual(field('name'), file.slice(0, -3), file + ': name = file name');
    assert.ok(field('description') && field('tools'), file + ': description and tools');
    models[field('name')] = field('model');
  }
  // mechanical checks run on a cheaper model; the independent reviews keep the session's model
  assert.deepStrictEqual(models, { 'factory-eval-author': 'sonnet', 'factory-plan-reviewer': 'inherit',
    'factory-task-reviewer': 'sonnet', 'factory-verifier': 'inherit' });
  // owned by the factory: in the manifest of a copy, listed for upgrade
  const copy = tempDir();
  for (const file of names) write(copy, '.claude/agents/' + file, fs.readFileSync(path.join(dir, file)));
  write(copy, 'blueprint.json', readRepo('blueprint.json'));
  const project = makeProject({ stage: 'building' });
  for (const file of names) write(project, '.claude/agents/' + file, fs.readFileSync(path.join(dir, file)));
  const r = runFactory(['manifest', copy], { cwd: project });
  assert.strictEqual(r.status, 0, r.stderr);
  const manifest = JSON.parse(fs.readFileSync(path.join(project, '.claude/factory-manifest.json'), 'utf8'));
  for (const file of names) assert.ok(Object.keys(manifest.files).includes('.claude/agents/' + file), file + ' in the manifest');
  assert.ok(readRepo('specs/templates/factory-upgrade/SKILL.md').includes('`.claude/agents/**`'), 'upgrade compares .claude/agents/**');
});

// --- the plugin: /sf:factory-start writes the skeleton with `factory init` (F5.1), F5 e2e ---

test('F5.1 the plugin factory-start writes the project with `factory init` and copies no factory file', () => {
  const text = fs.readFileSync(path.join(REPO, 'skills/factory-start/SKILL.md'), 'utf8');
  assert.match(text, /^name: factory-start$/m);
  assert.match(text, /^\s*factory init <project>$/m, 'the scaffold is one `factory init` call');
  assert.ok(text.includes('node "${CLAUDE_PLUGIN_ROOT}/runtime/factory.mjs"'), 'the CLI fallback');
  for (const old of ['git archive', 'FACTORY_DIR', '.claude/hooks/factory.mjs', 'factory.mjs install', 'factory.mjs manifest']) {
    assert.ok(!text.includes(old), 'no v2 copy step: ' + old);
  }
  assert.match(text, /\/sf:brief/, 'the next stage by its plugin name');
});

test('F5 e2e factory init, then the plugin hook guards the new project from its first journal line', () => {
  const dir = path.join(tempDir(), 'e2e-app');
  const init = spawnSync(process.execPath, [path.join(REPO, 'bin', 'factory'), 'init', dir], { encoding: 'utf8' });
  assert.strictEqual(init.status, 0, init.stderr);
  const plugin = (mode, payload) => spawnSync('sh', [path.join(REPO, 'hooks', 'factory.sh'), mode],
    { cwd: tempDir(), input: JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: REPO } });
  const r = plugin('guard', loadEvent('user_prompt_expansion', { cwd: dir, prompt: '/build', command_name: 'build' }));
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(JSON.parse(r.stdout).decision, 'block', r.stdout);
  const deny = plugin('guard', loadEvent('pre_tool_use_skill', { cwd: dir, tool_name: 'Write',
    tool_input: { file_path: path.join(dir, 'specs/journal.jsonl'), content: '' } }));
  assert.strictEqual(deny.status, 2, 'F3.7 in the init project');
  assert.deepStrictEqual(readJournal(dir).map((l) => [l.event, l.to || l.stage]),
    [['transition', 'idea'], ['block', 'idea'], ['block', 'idea']]);
});
