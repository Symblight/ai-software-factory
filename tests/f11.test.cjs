'use strict';
// F11 — a v2 project (a copy of the factory under .claude/) moves to the plugin with `factory migrate-plugin`
// (specs/PRODUCT.md → F11). The v2 project is built from this repo's files in the v2 layout; `claude` is faked on PATH.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { REPO, HOOKS_DIR, WRAPPER, v2Settings, tempDir, makeProject, loadEvent, readJournal } = require('./helpers.cjs');

const BIN = path.join(REPO, 'bin', 'factory');
const OWN_STACK = '## Stack & commands\n\n- Language / runtime: Go 1.22\n- Test: `go test ./...`\n';

function write(dir, rel, text) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
}

/** A fake `claude` CLI: `plugin list` prints `listing`. @returns {string} a PATH that finds it first */
function fakeClaude(listing) {
  const bin = tempDir();
  write(bin, 'claude', `#!/bin/sh\n[ "$1 $2" = "plugin list" ] && printf '%s\\n' '${listing}'\nexit 0\n`);
  fs.chmodSync(path.join(bin, 'claude'), 0o755);
  return `${bin}${path.delimiter}${process.env.PATH}`;
}
const INSTALLED = fakeClaude('  ❯ sf@spec-factory  Version: 3.0.0  Status: ✔ enabled');
const NOT_INSTALLED = fakeClaude('  ❯ other@somewhere  Version: 1.0.0');

/** A v2 project at stage building: blueprint, runtime, wrapper, two factory skills, an agent, settings with the factory
 * hook entries and its status line, the AGENTS.md rules + an own Stack, own specs, an own skill and an own hook entry;
 * then its manifest. */
function v2Project() {
  const dir = makeProject({ stage: 'building', git: true });
  write(dir, 'blueprint.json', fs.readFileSync(path.join(REPO, 'blueprint.json'), 'utf8'));
  write(dir, 'FACTORY.md', fs.readFileSync(path.join(REPO, 'FACTORY.md'), 'utf8'));
  write(dir, 'CLAUDE.md', '@AGENTS.md\n');
  fs.cpSync(HOOKS_DIR, path.join(dir, '.claude/hooks'), { recursive: true });
  fs.copyFileSync(WRAPPER, path.join(dir, '.claude/hooks/factory.sh'));
  for (const s of ['brief', 'build']) fs.cpSync(path.join(REPO, 'skills', s), path.join(dir, '.claude/skills', s), { recursive: true });
  write(dir, '.claude/agents/factory-verifier.md', fs.readFileSync(path.join(REPO, 'agents/factory-verifier.md'), 'utf8'));
  const rules = fs.readFileSync(path.join(REPO, 'AGENTS.md'), 'utf8').split('## Stack & commands')[0];
  write(dir, 'AGENTS.md', rules + OWN_STACK);
  const settings = JSON.parse(v2Settings(fs.readFileSync(path.join(REPO, '.claude/settings.json'), 'utf8')));
  settings.hooks.PreToolUse.push({ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo own-hook' }] });
  write(dir, '.claude/settings.json', JSON.stringify(settings, null, 2) + '\n');
  // the manifest records every factory file as the factory's copy (here: the project itself, before any change)
  const m = spawnSync(process.execPath, [path.join(dir, '.claude/hooks/factory.mjs'), 'manifest', dir], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(m.status, 0, m.stderr);
  write(dir, '.claude/skills/mine/SKILL.md', '---\nname: mine\n---\nown\n');
  write(dir, 'specs/PRODUCT.md', '# Product\n\n- F1.1 WHEN x THE SYSTEM SHALL y.\n');
  write(dir, 'src/app.go', 'package main\n');
  return dir;
}

const migrate = (dir, PATH) => spawnSync(process.execPath, [BIN, 'migrate-plugin'], { cwd: dir, encoding: 'utf8',
  env: { ...process.env, PATH } });
const snapshot = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).sort()
  .filter((f) => !f.startsWith('.git/') && f !== '.git' && fs.statSync(path.join(dir, f)).isFile())
  .map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
const settingsOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, '.claude/settings.json'), 'utf8'));
const hookCommands = (settings) => Object.values(settings.hooks || {}).flat().flatMap((g) => g.hooks.map((h) => h.command));

test('F11.1 without the sf plugin installed, migrate-plugin changes nothing and prints the install command', () => {
  for (const PATH of [NOT_INSTALLED, path.dirname(process.execPath)]) { // listed without sf · no `claude` at all
    const dir = v2Project();
    const before = snapshot(dir);
    const r = migrate(dir, PATH);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stdout, /claude plugin install sf@spec-factory/);
    assert.match(r.stdout, /claude plugin marketplace add /);
    for (const line of r.stderr.split('\n').filter(Boolean)) assert.match(line, /^[^\s:]+:\d+: \S/);
    assert.deepStrictEqual(snapshot(dir), before);
  }
});

test('F11.2 migrate-plugin deletes unchanged factory files, hook entries and v2 skills; lists every changed file kept', () => {
  const dir = v2Project();
  write(dir, '.claude/skills/build/SKILL.md', '---\nname: build\n---\nmy own build steps\n');
  const r = migrate(dir, INSTALLED);
  for (const gone of ['.claude/hooks/factory.mjs', '.claude/hooks/factory.sh', '.claude/hooks/factory', '.claude/skills/brief',
    '.claude/agents/factory-verifier.md', '.claude/factory-manifest.json', 'FACTORY.md']) {
    assert.ok(!fs.existsSync(path.join(dir, gone)), gone + ' deleted\n' + r.stdout);
  }
  assert.match(r.stdout, /^Kept, changed in the project \(1\):\n {2}\.claude\/skills\/build\/SKILL\.md$/m);
  assert.strictEqual(fs.readFileSync(path.join(dir, '.claude/skills/build/SKILL.md'), 'utf8'), '---\nname: build\n---\nmy own build steps\n');
  assert.ok(fs.existsSync(path.join(dir, '.claude/skills/mine/SKILL.md')), 'an own skill stays');
  const commands = hookCommands(settingsOf(dir));
  assert.deepStrictEqual(commands.filter((c) => /factory\.(sh|mjs)/.test(c)), [], 'no factory hook entry left');
  assert.ok(commands.includes('echo own-hook'), 'an own hook entry stays');
  // the kept build skill shadows /sf:build: doctor says so, exit 1
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /^\.claude\/skills\/build:0: project skill shadows the plugin stage/m);
});

test('F11.3 migrate-plugin keeps specs, the journal and the own Stack; blueprint.json only when it differs from the plugin\'s', () => {
  const dir = v2Project();
  const specs = Object.fromEntries(Object.entries(snapshot(dir)).filter(([f]) => f.startsWith('specs/')));
  assert.ok(specs['specs/journal.jsonl'] === undefined || typeof specs['specs/journal.jsonl'] === 'string');
  migrate(dir, INSTALLED);
  const after = snapshot(dir);
  for (const [f, text] of Object.entries(specs)) assert.strictEqual(after[f], text, f + ' byte-identical');
  assert.strictEqual(after['src/app.go'], 'package main\n');
  assert.ok(after['AGENTS.md'].endsWith(OWN_STACK), 'the own Stack & commands stays');
  assert.match(after['AGENTS.md'], /^## Rules$/m, 'the rules come back from the plugin');
  assert.ok(!('blueprint.json' in after), 'the same blueprint as the plugin\'s is deleted');
  // a blueprint changed in the project stays, and the project keeps using it
  const own = v2Project();
  const bp = JSON.parse(fs.readFileSync(path.join(own, 'blueprint.json'), 'utf8'));
  bp.stages.build.to.reverse();
  write(own, 'blueprint.json', JSON.stringify(bp, null, 2) + '\n');
  const r = migrate(own, INSTALLED);
  assert.ok(fs.existsSync(path.join(own, 'blueprint.json')), r.stdout);
  assert.match(r.stdout, /^blueprint\.json: kept — differs from the plugin's/m);
  assert.match(r.stdout, /^blueprint: \S+blueprint\.json \(project\)$/m);
});

test('F11.4 migrate-plugin writes factory.json and the plugin settings, then runs doctor (clean → exit 0)', () => {
  const dir = v2Project();
  const r = migrate(dir, INSTALLED);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, '.claude/factory.json'), 'utf8')).version.startsWith('^'));
  const s = settingsOf(dir);
  assert.ok(s.extraKnownMarketplaces['spec-factory'].source);
  assert.strictEqual(s.enabledPlugins['sf@spec-factory'], true);
  assert.strictEqual(s.permissions.deny.filter((d) => d === 'Edit(/specs/journal.jsonl)').length, 1);
  assert.deepStrictEqual(s.statusLine, { type: 'command', command: 'factory statusline' }, 'the v2 status line is rewritten');
  assert.match(r.stdout, /^doctor: ok$/m);
  // a rerun: nothing left to migrate, still clean
  const again = migrate(dir, INSTALLED);
  assert.strictEqual(again.status, 0, again.stdout + again.stderr);
  assert.deepStrictEqual(settingsOf(dir), s);
});

test('F11 e2e a v2 project migrates, then the plugin hook guards it and its journal goes on', () => {
  const dir = v2Project();
  const journal = readJournal(dir);
  assert.strictEqual(migrate(dir, INSTALLED).status, 0);
  const r = spawnSync('sh', [path.join(REPO, 'hooks', 'factory.sh'), 'guard'], { cwd: tempDir(), encoding: 'utf8',
    input: JSON.stringify(loadEvent('user_prompt_expansion', { cwd: dir, prompt: '/sf:deploy', command_name: 'sf:deploy' })) });
  assert.strictEqual(JSON.parse(r.stdout).decision, 'block', r.stdout + r.stderr);
  const after = readJournal(dir);
  assert.deepStrictEqual(after.slice(0, journal.length), journal, 'earlier journal lines unchanged');
  assert.strictEqual(after[after.length - 1].event, 'block');
});

test('F11.2 the v2 upgrade / remove skills say they are for v2 projects only and name migrate-plugin and the plugin update', () => {
  for (const s of ['factory-upgrade', 'factory-remove']) {
    const text = fs.readFileSync(path.join(REPO, 'templates', s, 'SKILL.md'), 'utf8');
    const head = text.split('\n## ')[0];
    assert.match(head, /\*\*v2 projects only\*\*/, s);
    assert.match(head, /factory migrate-plugin/, s);
    assert.match(head, s === 'factory-upgrade' ? /claude plugin update sf/ : /claude plugin uninstall sf/, s);
    assert.match(head, /\.claude\/factory\.json/, s + ': how to tell a plugin project');
  }
});

test('F11.3 migrate-plugin starts no journal and writes no specs file: a v2 project without a journal keeps none', () => {
  const dir = v2Project(); // stage building, no journal yet
  fs.rmSync(path.join(dir, 'specs/journal.jsonl'), { force: true });
  fs.rmSync(path.join(dir, 'specs/IDEA.md'), { force: true });
  const specsBefore = Object.keys(snapshot(dir)).filter((f) => f.startsWith('specs/'));
  const r = migrate(dir, INSTALLED);
  assert.deepStrictEqual(Object.keys(snapshot(dir)).filter((f) => f.startsWith('specs/')), specsBefore, r.stdout);
  assert.doesNotMatch(r.stdout, /^specs\//m, 'no specs line in the report');
  // a project with a journal keeps it byte-identical
  const withJournal = v2Project();
  write(withJournal, 'specs/journal.jsonl', '{"ts":"2026-01-01T00:00:00Z","event":"transition","from":null,"to":"building"}\n');
  migrate(withJournal, INSTALLED);
  assert.strictEqual(fs.readFileSync(path.join(withJournal, 'specs/journal.jsonl'), 'utf8'),
    '{"ts":"2026-01-01T00:00:00Z","event":"transition","from":null,"to":"building"}\n');
});
