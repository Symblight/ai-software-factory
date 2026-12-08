'use strict';
// F10 — the `factory` CLI (specs/PRODUCT.md → F10).
// `bin/factory` runs as a subprocess from a temp dir; skills are read from the repo (FACTORY_REPO_DIR).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { REPO, tempDir, makeProject, runFactory, repoPath } = require('./helpers.cjs');

const BIN = path.join(REPO, 'bin', 'factory');
const runBin = (bin, args, cwd) => spawnSync(bin, args, { cwd, encoding: 'utf8' });
const skillFiles = () => fs.readdirSync(path.join(REPO, 'skills'))
  .map((d) => path.join(REPO, 'skills', d, 'SKILL.md')).filter((f) => fs.existsSync(f));
const FALLBACK = 'node "${CLAUDE_PLUGIN_ROOT}/runtime/factory.mjs"';

test('F10.1 bin/factory is an executable node script that runs the runtime, also through a link from another folder', () => {
  const st = fs.statSync(BIN);
  assert.ok(st.mode & 0o111, 'bin/factory is executable');
  assert.match(fs.readFileSync(BIN, 'utf8'), /^#!\/usr\/bin\/env node\n/);
  const dir = makeProject({ stage: 'building' });
  const direct = runBin(BIN, ['next', 'build'], dir);
  assert.strictEqual(direct.status, 0, direct.stderr);
  assert.match(direct.stdout, /\/sf:verify/);
  const link = path.join(tempDir(), 'factory');
  fs.symlinkSync(BIN, link);
  const viaLink = runBin(link, ['next', 'build'], dir);
  assert.deepStrictEqual([viaLink.status, viaLink.stdout], [0, direct.stdout]);
});

test('F10.1 skills call `factory <command>` with the plugin-root fallback, never the old runtime path', () => {
  for (const file of skillFiles()) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(REPO, file);
    assert.doesNotMatch(text, /node \.claude\/hooks\/factory\.mjs|`factory\.mjs /, rel + ' still calls the old runtime path');
    if (/`factory [a-z]|^\s*factory [a-z]/m.test(text)) assert.ok(text.includes(FALLBACK), rel + ' calls `factory` without the fallback');
  }
});

test('F10.5 a failing command prints every error as `<file>:<line>: <reason>`, exits 1 and writes nothing', () => {
  const dir = makeProject({ stage: 'building', blueprint: '{ "broken": ' });
  const snapshot = () => fs.readdirSync(dir, { recursive: true }).sort()
    .map((f) => [f, fs.statSync(path.join(dir, f)).isFile() ? fs.readFileSync(path.join(dir, f), 'utf8') : '']);
  const before = JSON.stringify(snapshot());
  const runs = [['nope'], ['status', 'nope.md', 'draft'], ['next', 'nope'], ['check', path.join(dir, 'blueprint.json')], ['ticket', 'take']];
  for (const args of runs) {
    const r = runFactory(args, { cwd: dir, env: { NO_COLOR: '1' } });
    assert.strictEqual(r.status, 1, args.join(' '));
    const lines = r.stderr.split('\n').filter(Boolean);
    assert.ok(lines.length > 0, args.join(' ') + ': no error printed');
    for (const line of lines) assert.match(line, /^[^\s:]+:\d+: \S/, `${args.join(' ')}: ${line}`);
  }
  assert.strictEqual(JSON.stringify(snapshot()), before);
});

// --- F10.2 `factory init`: the project skeleton, its settings and the first journal line; never overwrites ---

const INIT_FILES = ['specs/README.md', 'specs/IDEA.md', 'AGENTS.md', 'CLAUDE.md', '.claude/factory.json', '.claude/settings.json',
  'specs/journal.jsonl'];
const readText = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const pluginVersion = () => JSON.parse(fs.readFileSync(path.join(REPO, '.claude-plugin/plugin.json'), 'utf8')).version;

test('F10.2 init writes the skeleton, factory.json, the plugin settings and the journal line → idea', () => {
  const dir = path.join(tempDir(), 'my-app');
  const r = runBin(BIN, ['init', dir], tempDir());
  assert.strictEqual(r.status, 0, r.stderr);
  for (const rel of INIT_FILES) {
    assert.ok(fs.existsSync(path.join(dir, rel)), rel);
    assert.match(r.stdout, new RegExp('^' + rel.replace(/\./g, '\\.') + ': written$', 'm'), rel);
  }
  // the README: the folder name as title, stage idea
  const readme = readText(dir, 'specs/README.md');
  assert.match(readme, /^# my-app\n/);
  assert.match(readme, /^\*\*idea\*\* → briefed/m);
  assert.match(readText(dir, 'specs/IDEA.md'), /^## Problem$/m);
  // AGENTS.md: the plugin's rules, Stack & commands still TODO with the Provider / Tickets keys
  const agents = readText(dir, 'AGENTS.md');
  assert.match(agents, /^## Rules$/m);
  assert.match(agents, /^- Test: TODO/m);
  assert.match(agents, /^- Provider: github$/m);
  assert.match(agents, /^- Tickets: local$/m);
  assert.doesNotMatch(agents, /node --test tests\//, "the factory repo's own commands are not copied");
  assert.strictEqual(readText(dir, 'CLAUDE.md'), '@AGENTS.md\n');
  // factory.json: the plugin and a range the running plugin satisfies
  const config = JSON.parse(readText(dir, '.claude/factory.json'));
  assert.deepStrictEqual(config, { plugin: 'sf', version: '^' + pluginVersion() });
  // settings: marketplace, enabled plugin, journal deny, status line
  const settings = JSON.parse(readText(dir, '.claude/settings.json'));
  const source = settings.extraKnownMarketplaces['spec-factory'].source;
  const kinds = { github: ['repo'], git: ['url'], directory: ['path'] };
  assert.ok(source && kinds[source.source], JSON.stringify(source));
  for (const key of kinds[source.source]) assert.ok(typeof source[key] === 'string' && source[key], key);
  assert.strictEqual(settings.enabledPlugins['sf@spec-factory'], true);
  assert.deepStrictEqual(settings.permissions.deny, ['Edit(/specs/journal.jsonl)']);
  assert.deepStrictEqual(settings.statusLine, { type: 'command', command: 'factory statusline' });
  assert.strictEqual(settings.hooks, undefined, 'the hooks come from the plugin');
  // the journal: one transition line → idea
  const journal = readText(dir, 'specs/journal.jsonl').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepStrictEqual(journal.map((l) => [l.event, l.from, l.to]), [['transition', null, 'idea']]);
  // F5.1: blueprint, runtime, hooks and skills stay in the plugin
  for (const rel of ['blueprint.json', '.claude/hooks', '.claude/skills', '.claude/agents', 'specs/templates', 'FACTORY.md']) {
    assert.ok(!fs.existsSync(path.join(dir, rel)), rel + ' is not copied');
  }
  // the project works with the plugin's blueprint
  const next = runBin(BIN, ['next', 'factory-start'], dir);
  assert.strictEqual(next.status, 0, next.stderr);
});

test('F10.2 init in the current folder never overwrites a file and a rerun writes nothing', () => {
  const dir = tempDir();
  const own = { 'AGENTS.md': '# Mine\n', '.claude/settings.json': '{"model":"x"}\n', 'specs/IDEA.md': '# Idea\nmine\n' };
  for (const [rel, text] of Object.entries(own)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  const r = runBin(BIN, ['init'], dir);
  assert.strictEqual(r.status, 0, r.stderr);
  for (const [rel, text] of Object.entries(own)) {
    assert.strictEqual(readText(dir, rel), text, rel + ' kept byte-identical');
    assert.match(r.stdout, new RegExp('^' + rel.replace(/\./g, '\\.') + ': kept \\(exists\\)', 'm'), rel);
  }
  assert.match(r.stdout, /^\.claude\/settings\.json: kept \(exists\).*enabledPlugins.*statusLine/m, 'names what to add to the settings');
  const snap = () => fs.readdirSync(dir, { recursive: true }).sort()
    .map((f) => [f, fs.statSync(path.join(dir, f)).isFile() ? fs.readFileSync(path.join(dir, f), 'utf8') : '']);
  const before = JSON.stringify(snap());
  const again = runBin(BIN, ['init'], dir);
  assert.strictEqual(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stdout, /: written$/m);
  assert.strictEqual(JSON.stringify(snap()), before, 'a rerun changes nothing — the journal keeps one line');
});

test('F10.2 init into a path that is a file, or with two folders, writes nothing and exits 1', () => {
  const file = path.join(tempDir(), 'taken');
  fs.writeFileSync(file, 'x');
  for (const args of [['init', file], ['init', tempDir(), tempDir()]]) {
    const r = runBin(BIN, args, tempDir());
    assert.strictEqual(r.status, 1, args.join(' '));
    assert.match(r.stderr, /^[^\s:]+:\d+: \S/);
  }
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'x');
  // a write that fails midway (specs/ is read-only) takes back what this run wrote
  const ro = tempDir();
  fs.mkdirSync(path.join(ro, 'specs'));
  fs.chmodSync(path.join(ro, 'specs'), 0o555);
  const r = runBin(BIN, ['init'], ro);
  fs.chmodSync(path.join(ro, 'specs'), 0o755);
  if (process.getuid && process.getuid() !== 0) {
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stderr, /^[^\s:]+:\d+: \S/);
    assert.deepStrictEqual(fs.readdirSync(ro, { recursive: true }).sort(), ['specs'], 'nothing left behind');
  }
});

// --- F10.3 `factory packet`, F10.4 `factory doctor`, F10 e2e ---

const PRODUCT_MD = ['# Product', '', '### F1. Hello', '- F1.1 WHEN asked THE SYSTEM SHALL print `hello`.', '- F1.2 IF the name is empty',
  '  THEN THE SYSTEM SHALL print `who?`.', '### F2. Bye', '- F2.1 WHEN done THE SYSTEM SHALL print `bye`.', '- E1 ≥ 90% of 20 cases → polite.', ''].join('\n');
const TASKS_MD = ['# Tasks', '', '- [x] T1 (step 1 · F1.1, F1.2) Hello', '  - Files: `src/hello.js`', '- [ ] T2 (step 2 · F2.1) Bye',
  '  - Files: `src/bye.js`', ''].join('\n');
const OVERVIEW_MD = ['# Tech overview', '', '## Components', '', '| Component | Does | Serves |', '|---|---|---|',
  '| `hello` | greets | F1 |', '| `bye` | leaves | F2 |', '', '## Data model', '', '- none', ''].join('\n');
const REVIEW_MD = ['# Tech review', '', '## Round 1 · x', 'Verdict: FAIL', '1. [blocker] old', '', '## Round 2 · y',
  'Verdict: PASS-with-fixes', '1. [major] Components: no error criterion for F2.1', '2. [minor] naming', '3. [minor] wording',
  '### Minor decisions', '- 2 → accept', '- 3 → fix', '### Fixes applied', '- 1 → added F2.2', ''].join('\n');
const VERIFY_MD = ['# Verify', '', '## Round 1 · x', 'Verdict: FAIL', '- B1 [blocker] F1.2 has no test', '- m1 [minor] style',
  '### Accepted by user', '- m1 style — accepted', ''].join('\n');
const packetProject = () => {
  const dir = makeProject({ stage: 'building', git: true, files: { 'specs/PRODUCT.md': PRODUCT_MD, 'specs/tasks.md': TASKS_MD,
    'specs/tech-overview.md': OVERVIEW_MD, 'specs/tech-review.md': REVIEW_MD, 'specs/verify.md': VERIFY_MD,
    'AGENTS.md': '# A\n\n## Stack & commands\n\n- Test: `node --test`\n' } });
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src', 'bye.js'), 'module.exports = 1;\n');
  return dir;
};
const parts = (out) => Object.fromEntries(out.split(/^## /m).filter(Boolean).map((p) => {
  const [title, ...rest] = p.trimEnd().split('\n');
  return [title, rest];
}));

test('F10.3 packet build T<n> prints the task, its EARS lines, its components and the changed files', () => {
  const dir = packetProject();
  const r = runBin(BIN, ['packet', 'build', 'T1'], dir);
  assert.strictEqual(r.status, 0, r.stderr);
  const p = parts(r.stdout);
  assert.deepStrictEqual(p.Task, ['- [x] T1 (step 1 · F1.1, F1.2) Hello', '  - Files: `src/hello.js`']);
  assert.deepStrictEqual(p.EARS, ['- F1.1 WHEN asked THE SYSTEM SHALL print `hello`.', '- F1.2 IF the name is empty',
    '  THEN THE SYSTEM SHALL print `who?`.']);
  assert.deepStrictEqual(p['tech-overview → Components'], ['| `hello` | greets | F1 |']);
  assert.deepStrictEqual(p['Changed files'], ['src/bye.js'], 'uncommitted code; specs/ left out');
});

test('F10.3 packet review / verify print every id line, the last round\'s open issues and the accepted minors', () => {
  const dir = packetProject();
  const review = parts(runBin(BIN, ['packet', 'review'], dir).stdout);
  assert.strictEqual(review.EARS.length, 5, 'F1.1, F1.2 (2 lines), F2.1, E1');
  assert.deepStrictEqual(review['AGENTS.md → Stack & commands'], ['- Test: `node --test`']);
  assert.deepStrictEqual(review['Open issues (last round)'], ['1. [major] Components: no error criterion for F2.1']);
  assert.deepStrictEqual(review['Fixes applied (last round)'], ['- 1 → added F2.2']);
  assert.deepStrictEqual(review['Accepted minors'], ['- 2 → accept']);
  const verify = parts(runBin(BIN, ['packet', 'verify'], dir).stdout);
  assert.ok(verify['Code files'].includes('src/bye.js'));
  assert.ok(!verify['Code files'].some((f) => f.startsWith('specs/')));
  assert.deepStrictEqual(verify['Open issues (last round)'], ['- B1 [blocker] F1.2 has no test']);
  assert.deepStrictEqual(verify['Accepted minors'], ['- m1 style — accepted']);
});

test('F10.3 packet with a bad kind, a missing task or no PRODUCT.md writes nothing and exits 1 with file:line', () => {
  const dir = packetProject();
  const bare = makeProject({ stage: 'building' });
  for (const [args, cwd] of [[['packet'], dir], [['packet', 'build'], dir], [['packet', 'build', 'T9'], dir], [['packet', 'ship'], dir],
    [['packet', 'review'], bare], [['packet', 'verify'], tempDir()]]) {
    const r = runBin(BIN, args, cwd);
    assert.strictEqual(r.status, 1, args.join(' '));
    assert.strictEqual(r.stdout, '', args.join(' '));
    for (const line of r.stderr.split('\n').filter(Boolean)) assert.match(line, /^[^\s:]+:\d+: \S/);
  }
});

test('F10.4 doctor on a fresh init project: version within range, plugin blueprint, exit 0', () => {
  const dir = path.join(tempDir(), 'doc-ok');
  runBin(BIN, ['init', dir], tempDir());
  const r = runBin(BIN, ['doctor'], dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /^version: plugin sf \S+ within \^/m);
  assert.match(r.stdout, /^blueprint: \S+blueprint\.json \(plugin\)$/m);
  assert.match(r.stdout, /^doctor: ok$/m);
});

test('F10.4 doctor reports version out of range, duplicate hooks, shadowing skills and v2 leftovers; exit 1', () => {
  const dir = path.join(tempDir(), 'doc-bad');
  runBin(BIN, ['init', dir], tempDir());
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  w('.claude/factory.json', JSON.stringify({ plugin: 'sf', version: '^0.0.1' }));
  w('.claude/settings.local.json', JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command',
    command: '"$CLAUDE_PROJECT_DIR"/.claude/hooks/factory.sh note' }] }],
  PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo own' }] }] } }));
  w('.claude/skills/brief/SKILL.md', '---\nname: brief\n---\n');
  w('.claude/skills/mine/SKILL.md', '---\nname: mine\n---\n');
  w('.claude/hooks/factory.mjs', '');
  w('.claude/factory-manifest.json', '{}');
  w('.claude/agents/factory-verifier.md', '');
  const r = runBin(BIN, ['doctor'], dir);
  assert.strictEqual(r.status, 1);
  const lines = r.stderr.split('\n').filter(Boolean);
  for (const line of lines) assert.match(line, /^[^\s:]+:\d+: \S/);
  const has = (re) => assert.ok(lines.some((l) => re.test(l)), re + '\n' + r.stderr);
  has(/^\.claude\/factory\.json:0: plugin sf \S+ is outside version \^0\.0\.1/);
  has(/^\.claude\/settings\.local\.json:0: hook Stop runs .*factory\.sh note/);
  has(/^\.claude\/skills\/brief:0: project skill shadows the plugin stage/);
  has(/^\.claude\/hooks\/factory\.mjs:0: leftover v2 file/);
  has(/^\.claude\/factory-manifest\.json:0: leftover v2 file/);
  has(/^\.claude\/agents\/factory-verifier\.md:0: leftover v2 file/);
  assert.strictEqual(lines.length, 6, 'the own skill and the own hook are not findings:\n' + r.stderr);
  assert.match(r.stdout, /^doctor: 6 finding\(s\)$/m);
});

test('F10 e2e init → doctor clean → packet build for a task the project adds; every command through bin/factory', () => {
  const dir = path.join(tempDir(), 'e2e10');
  assert.strictEqual(runBin(BIN, ['init', dir], tempDir()).status, 0);
  assert.strictEqual(runBin(BIN, ['doctor'], dir).status, 0);
  fs.writeFileSync(path.join(dir, 'specs/PRODUCT.md'), PRODUCT_MD);
  fs.writeFileSync(path.join(dir, 'specs/tasks.md'), TASKS_MD);
  const r = runBin(BIN, ['packet', 'build', 'T2'], dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(parts(r.stdout).EARS, ['- F2.1 WHEN done THE SYSTEM SHALL print `bye`.']);
  assert.deepStrictEqual(parts(r.stdout)['tech-overview → Components'], ['none']);
});

// --- F10.6 brownfield: init in a folder that already has code records `Mode: brownfield`; the stages read the code ---

const writeAll = (dir, files) => {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
};

test('F10.6 init in a folder with a manifest or a source file prints brownfield and records it in specs/README.md', () => {
  for (const [files, evidence] of [[{ 'package.json': '{}\n' }, 'package.json'], [{ 'src/api/app.py': 'x = 1\n' }, 'src/api/app.py']]) {
    const dir = tempDir();
    writeAll(dir, files);
    const r = runBin(BIN, ['init'], dir);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`^mode: brownfield \\(found ${evidence.replace(/\./g, '\\.')}\\)$`, 'm'));
    const readme = readText(dir, 'specs/README.md');
    assert.match(readme, /^- Human checks: —\n- Mode: brownfield$/m, 'the line sits in ## Stage');
    for (const [rel, text] of Object.entries(files)) assert.strictEqual(readText(dir, rel), text, rel + ' kept');
  }
});

test('F10.6 init stays greenfield in a new folder, and for code only in dot folders, dependencies, specs/ or > 3 deep', () => {
  const fresh = path.join(tempDir(), 'new-app');
  const r0 = runBin(BIN, ['init', fresh], tempDir());
  assert.strictEqual(r0.status, 0, r0.stderr);
  assert.doesNotMatch(r0.stdout, /brownfield/);
  assert.doesNotMatch(readText(fresh, 'specs/README.md'), /Mode:/);
  const dir = tempDir();
  writeAll(dir, { '.git/hooks/x.sh': '', 'node_modules/a/index.js': '', 'specs/sources/x.py': '', 'a/b/c/d.go': '',
    'README.md': '# mine\n', 'notes.txt': 'x\n' });
  const r = runBin(BIN, ['init'], dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /brownfield/);
  assert.doesNotMatch(readText(dir, 'specs/README.md'), /Mode:/);
});

test('F10.6 init on a project whose README exists keeps it byte-identical, brownfield or not', () => {
  const dir = tempDir();
  writeAll(dir, { 'go.mod': 'module x\n', 'specs/README.md': '# mine\n' });
  const r = runBin(BIN, ['init'], dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(readText(dir, 'specs/README.md'), '# mine\n');
});

test('F10.7 the stages handle brownfield: brief marks (existing), tech-plan reads the stack from code, backlog maps tests', () => {
  const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
  const norm = (s) => s.toLowerCase().replace(/[`*]/g, '').replace(/\s+/g, ' ');
  const brief = norm(read('skills/brief/SKILL.md'));
  assert.ok(brief.includes("grep -q '^- mode: brownfield' specs/readme.md"), 'brief detects the mode from the README');
  assert.ok(brief.includes('specs/sources/codebase.md'), 'brief writes the codebase source');
  assert.match(brief, /\(existing\)[^]*one numbered list/, '(existing) criteria are confirmed at the gate');
  const plan = norm(read('skills/tech-plan/SKILL.md'));
  assert.ok(plan.includes('## brownfield') && plan.includes('(from code: <file>)'), 'tech-plan fills stack.yml from the code');
  assert.match(plan, /never plan a rewrite/);
  assert.match(plan, /scaffold names only files that do not exist/);
  const backlog = norm(read('skills/backlog/SKILL.md'));
  assert.match(backlog, /map tests: <feature>/);
  assert.match(backlog, /never an implementation task for an \(existing\) id/);
  const build = norm(read('skills/build/SKILL.md'));
  assert.match(build, /\(existing\) id[^.]*green on the current code is expected/);
  assert.match(build, /never a change to the existing code/);
  assert.match(norm(read('skills/factory-start/SKILL.md')), /mode: brownfield \(found <file>\)/);
  assert.match(norm(read('README.md')), /brownfield/);
});
