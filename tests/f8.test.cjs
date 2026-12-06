'use strict';
// F8 — removing the factory (specs/PRODUCT.md → F8.1, F8.3–F8.8): `factory.mjs manifest <factory copy dir>` and
// `factory.mjs uninstall [--yes]` — the latter always with the working directory inside a temp project.
// The factory copy dir is a temp copy of the repo's template files (what `git archive` extracts); the project is a
// temp project that received those files. Never run against this repo's own .claude/ or specs/.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { REPO, HOOKS_DIR, WRAPPER, tempDir, makeProject, runFactory, repoPath } = require('./helpers.cjs');

const MANIFEST = '.claude/factory-manifest.json';
const SETTINGS = '.claude/settings.json';
const JOURNAL = 'specs/journal.jsonl';
const SKILL = '.claude/skills/build/SKILL.md';
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

function write(dir, rel, text) {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function copyTree(from, to) {
  const stat = fs.statSync(from);
  if (!stat.isDirectory()) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    return;
  }
  for (const name of fs.readdirSync(from)) copyTree(path.join(from, name), path.join(to, name));
}

/** Relative paths (`/`-separated, sorted) of every file under dir. */
function listFiles(dir, rel = '') {
  const out = [];
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const child = rel ? rel + '/' + entry.name : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(dir, child));
    else out.push(child);
  }
  return out.sort();
}

/** A factory copy dir: the template tree of the repo, the hook runtime from HOOKS_DIR (the runtime under test). */
function makeCopy() {
  const dir = tempDir();
  for (const rel of ['blueprint.json', 'FACTORY.md', 'AGENTS.md', 'CLAUDE.md', 'README.md', '.gitignore', SETTINGS,
    '.claude/skills', '.claude/agents', 'specs/templates']) {
    copyTree(repoPath(rel), path.join(dir, rel));
  }
  copyTree(HOOKS_DIR, path.join(dir, '.claude/hooks'));
  // the v2 layout: the wrapper and the test hook beside the runtime; settings call them there
  fs.copyFileSync(WRAPPER, path.join(dir, '.claude/hooks/factory.sh'));
  fs.copyFileSync(path.join(REPO, '.claude/hooks/test-on-stop.sh'), path.join(dir, '.claude/hooks/test-on-stop.sh'));
  const settings = path.join(dir, SETTINGS);
  fs.writeFileSync(settings, fs.readFileSync(settings, 'utf8').split('/hooks/factory.sh').join('/.claude/hooks/factory.sh')
    .split('/runtime/factory.mjs').join('/.claude/hooks/factory.mjs'));
  return dir;
}

/** A project that received every file of the copy dir, plus its own specs. */
function makeInstalled(copy) {
  const dir = makeProject({ stage: 'building' });
  copyTree(copy, dir);
  return dir;
}

/** The paths of the copy dir the factory owns in a project (tech-overview → Data model; T33). */
function ownedPaths(copy) {
  return listFiles(copy).filter((rel) => ['blueprint.json', 'FACTORY.md', 'CLAUDE.md'].includes(rel)
    || rel.startsWith('.claude/skills/') || rel.startsWith('.claude/agents/') || rel.startsWith('.claude/hooks/')
    || (rel.startsWith('specs/templates/') && !/^specs\/templates\/factory-(start|upgrade|remove)\//.test(rel)));
}

/** AGENTS.md without `## Stack & commands` (the heading up to the next `## ` or the end). */
function rules(text) {
  const lines = text.split('\n');
  const from = lines.findIndex((l) => l.trimEnd() === '## Stack & commands');
  if (from < 0) return text;
  let to = lines.findIndex((l, i) => i > from && l.startsWith('## '));
  if (to < 0) to = lines.length;
  return [...lines.slice(0, from), ...lines.slice(to)].join('\n');
}

const readManifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), 'utf8'));
const manifest = (dir, copy) => runFactory(['manifest', copy], { cwd: dir });

test('F8.1 manifest records every factory file identical to the copy with its sha256', () => {
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  const settings = fs.readFileSync(path.join(dir, SETTINGS));
  const r = manifest(dir, copy);
  assert.strictEqual(r.status, 0, r.stderr);
  const m = readManifest(dir);
  const owned = ownedPaths(copy);
  assert.ok(owned.length > 20, 'the copy holds the factory tree');
  assert.deepStrictEqual(Object.keys(m.files), owned);
  for (const rel of owned) assert.strictEqual(m.files[rel], sha256(fs.readFileSync(path.join(dir, rel))), rel);
  assert.deepStrictEqual(Object.keys(m), ['version', 'files', 'agents_rules']);
  assert.strictEqual(m.version, 1);
  for (const rel of ['blueprint.json', 'FACTORY.md', 'CLAUDE.md', SKILL, '.claude/hooks/factory.mjs',
    '.claude/hooks/factory/commands.mjs', 'specs/templates/PRODUCT.md']) assert.ok(rel in m.files, rel);
  // never recorded: the project's own or merged files, and the delivery skills kept in specs/templates/
  for (const rel of ['AGENTS.md', SETTINGS, '.gitignore', 'README.md', 'specs/README.md', MANIFEST,
    'specs/templates/factory-start/SKILL.md', 'specs/templates/factory-upgrade/SKILL.md']) {
    assert.ok(!(rel in m.files), rel);
  }
  assert.strictEqual(r.stdout, `${path.join(dir, MANIFEST)}: ${owned.length} file(s) recorded\n`);
  assert.deepStrictEqual(fs.readFileSync(path.join(dir, SETTINGS)), settings, 'settings untouched');
  assert.ok(!fs.existsSync(path.join(dir, JOURNAL)), 'journal untouched');
});

test('F8.1 manifest does not record a developer\'s own skill or hook', () => {
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  write(dir, '.claude/skills/my-own/SKILL.md', '# mine\n');
  write(dir, '.claude/hooks/my-hook.sh', '#!/bin/sh\n');
  assert.strictEqual(manifest(dir, copy).status, 0);
  const m = readManifest(dir);
  assert.ok(!('.claude/skills/my-own/SKILL.md' in m.files));
  assert.ok(!('.claude/hooks/my-hook.sh' in m.files));
  assert.deepStrictEqual(Object.keys(m.files), ownedPaths(copy));
});

test('F8.1 manifest does not record a factory file changed or missing in the project', () => {
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  fs.appendFileSync(path.join(dir, SKILL), '\nmy own step\n');
  fs.rmSync(path.join(dir, 'specs/templates/PRODUCT.md'));
  const r = manifest(dir, copy);
  assert.strictEqual(r.status, 0, r.stderr);
  const m = readManifest(dir);
  const expected = ownedPaths(copy).filter((rel) => rel !== SKILL && rel !== 'specs/templates/PRODUCT.md');
  assert.deepStrictEqual(Object.keys(m.files), expected);
  assert.strictEqual(r.stdout, `${path.join(dir, MANIFEST)}: ${expected.length} file(s) recorded\n`);
});

test('F8.1 manifest records the AGENTS.md rules checksum without Stack & commands', () => {
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  const agents = fs.readFileSync(path.join(copy, 'AGENTS.md'), 'utf8');
  assert.ok(agents.includes('\n## Stack & commands\n'), 'the factory AGENTS.md has the section');
  assert.notStrictEqual(rules(agents), agents);
  // the project's own Stack & commands lines never change the rules checksum
  const own = rules(agents).trimEnd() + '\n\n## Stack & commands\n\n- Language / runtime: Go 1.23\n- Test: `go test ./...`\n';
  write(dir, 'AGENTS.md', own);
  assert.strictEqual(manifest(dir, copy).status, 0);
  assert.strictEqual(readManifest(dir).agents_rules, sha256(rules(agents)));
  assert.strictEqual(rules(own), rules(agents));
});

test('F8.1 manifest rules checksum equals the sha256 of one literal rules text', () => {
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  write(copy, 'AGENTS.md', '# AGENTS.md\n\n## Rules\n\n1. One.\n\n## Stack & commands\n\n- Test: none\n\n## After\n\nkept\n');
  write(dir, 'AGENTS.md',
    '# AGENTS.md\n\n## Rules\n\n1. One.\n\n## Stack & commands\n\n- Test: `go test ./...`\n- Run: x\n\n## After\n\nkept\n');
  assert.strictEqual(manifest(dir, copy).status, 0);
  assert.strictEqual(readManifest(dir).agents_rules, sha256('# AGENTS.md\n\n## Rules\n\n1. One.\n\n## After\n\nkept\n'));
});

test('F8.1 manifest skips a factory file whose copy is unreadable and still writes the manifest', (t) => {
  if (process.getuid && process.getuid() === 0) return t.skip('root reads a mode-000 file');
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  fs.chmodSync(path.join(copy, SKILL), 0o000);
  const r = manifest(dir, copy);
  fs.chmodSync(path.join(copy, SKILL), 0o644);
  assert.strictEqual(r.status, 0, r.stderr);
  const expected = ownedPaths(copy).filter((rel) => rel !== SKILL);
  assert.deepStrictEqual(Object.keys(readManifest(dir).files), expected);
  assert.strictEqual(r.stdout, `${path.join(dir, MANIFEST)}: ${expected.length} file(s) recorded\n`);
});

test('F8.1 manifest that cannot be written leaves no temp file and exits 1', () => {
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  fs.mkdirSync(path.join(dir, MANIFEST)); // a folder at the manifest path: the rename fails
  const r = manifest(dir, copy);
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /^\S+:\d+: manifest error: /);
  assert.strictEqual(r.stdout, '');
  assert.ok(!fs.existsSync(path.join(dir, MANIFEST + '.tmp')), 'no temp file left');
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, MANIFEST)), [], 'the folder at the manifest path is untouched');
});

test('F8.1 manifest records no AGENTS.md rules checksum when the rules were changed or AGENTS.md is missing', () => {
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  const agents = fs.readFileSync(path.join(copy, 'AGENTS.md'), 'utf8');
  write(dir, 'AGENTS.md', agents.replace('## Rules', '## Rules\n\n0. My own rule.'));
  assert.strictEqual(manifest(dir, copy).status, 0);
  assert.strictEqual(readManifest(dir).agents_rules, null);
  fs.rmSync(path.join(dir, 'AGENTS.md'));
  assert.strictEqual(manifest(dir, copy).status, 0);
  assert.strictEqual(readManifest(dir).agents_rules, null);
});

test('F8.1 manifest rerun with nothing changed writes a byte-identical manifest', () => {
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  const first = manifest(dir, copy);
  assert.strictEqual(first.status, 0, first.stderr);
  const bytes = fs.readFileSync(path.join(dir, MANIFEST));
  const second = manifest(dir, copy);
  assert.strictEqual(second.status, 0, second.stderr);
  assert.deepStrictEqual(fs.readFileSync(path.join(dir, MANIFEST)), bytes);
  assert.strictEqual(second.stdout, first.stdout);
  assert.deepStrictEqual(listFiles(path.join(dir, '.claude')).filter((f) => f.startsWith('factory-manifest')),
    ['factory-manifest.json'], 'no temp file left');
});

test('F8.8 manifest with a missing or factory-less copy dir writes nothing, names the folder, exits 1', () => {
  const copy = makeCopy();
  const missing = path.join(tempDir(), 'no-such-dir');
  const empty = tempDir();
  const notDir = path.join(tempDir(), 'file.txt');
  fs.writeFileSync(notDir, 'x');
  const foreign = tempDir(); // files, but none the factory owns in a project
  for (const rel of ['AGENTS.md', 'README.md', '.gitignore', SETTINGS, 'specs/templates/factory-start/SKILL.md']) {
    copyTree(repoPath(rel), path.join(foreign, rel));
  }
  write(foreign, 'specs/README.md', '# x\n');
  write(foreign, 'tests/a.test.cjs', '');
  for (const folder of [missing, empty, notDir, foreign]) {
    const dir = makeInstalled(copy);
    const r = manifest(dir, folder);
    assert.strictEqual(r.status, 1, folder);
    assert.ok(r.stderr.includes(folder), `stderr names the folder: ${r.stderr}`);
    assert.strictEqual(r.stdout, '');
    assert.ok(!fs.existsSync(path.join(dir, MANIFEST)), 'no manifest written: ' + folder);
    // an existing manifest stays untouched
    write(dir, MANIFEST, '{"version":1,"files":{"blueprint.json":"old"},"agents_rules":null}\n');
    const again = manifest(dir, folder);
    assert.strictEqual(again.status, 1);
    assert.strictEqual(fs.readFileSync(path.join(dir, MANIFEST), 'utf8'),
      '{"version":1,"files":{"blueprint.json":"old"},"agents_rules":null}\n');
  }
});

test('F8.8 manifest without a copy dir argument writes nothing and exits 1', () => {
  const dir = makeInstalled(makeCopy());
  const r = runFactory(['manifest'], { cwd: dir });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /manifest error: .*factory copy dir/);
  assert.ok(!fs.existsSync(path.join(dir, MANIFEST)));
});

// --- uninstall (F8.3–F8.7) ---

const AGENTS = 'AGENTS.md';
const HOOK = '"$CLAUDE_PROJECT_DIR"/.claude/hooks/factory.sh';
const DENY = 'Edit(/specs/journal.jsonl)';
const OWN_HOOK = { type: 'command', command: '"$CLAUDE_PROJECT_DIR"/.claude/hooks/my-hook.sh', timeout: 30 };
const OWN_SETTINGS = {
  model: 'opus',
  hooks: { Stop: [{ hooks: [OWN_HOOK] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo mine' }] }] },
  permissions: { allow: ['Bash(npm test)'], deny: ['Read(./.env)'] },
};
const uninstall = (dir, ...args) => runFactory(['uninstall', ...args], { cwd: dir });
const readSettings = (dir) => JSON.parse(fs.readFileSync(path.join(dir, SETTINGS), 'utf8'));

/** {path: sha256} of every file under dir (a link is read through). */
function snapshot(dir) {
  const out = {};
  for (const rel of listFiles(dir)) out[rel] = sha256(fs.readFileSync(path.join(dir, rel)));
  return out;
}

/** Every command string of the settings' hook entries. */
function hookCommands(settings) {
  const out = [];
  for (const groups of Object.values(settings.hooks || {})) {
    for (const group of groups) for (const h of group.hooks) out.push(h.command);
  }
  return out;
}

/** A project with the factory installed by the real commands: files of the copy, `install`, `manifest`.
 * `settings`: the project's own settings before `install` (undefined → the copy's file, null → none). */
function installed(copy, { settings } = {}) {
  const dir = makeInstalled(copy);
  if (settings === null) fs.rmSync(path.join(dir, SETTINGS));
  else if (settings !== undefined) write(dir, SETTINGS, JSON.stringify(settings, null, 2) + '\n');
  for (const args of [['install'], ['manifest', copy]]) {
    const r = runFactory(args, { cwd: dir });
    assert.strictEqual(r.status, 0, r.stderr);
  }
  return dir;
}

test('F8.7 uninstall without a manifest deletes nothing, names factory-upgrade, exits 1', () => {
  const copy = makeCopy();
  for (const bad of [null, '', '{not json', '[]', '{"version":1}', '{"version":1,"files":{"blueprint.json":7},"agents_rules":null}',
    '{"version":1,"files":["blueprint.json"],"agents_rules":null}']) {
    const dir = installed(copy);
    if (bad === null) fs.rmSync(path.join(dir, MANIFEST));
    else write(dir, MANIFEST, bad);
    const before = snapshot(dir);
    for (const args of [[], ['--yes']]) {
      const r = uninstall(dir, ...args);
      assert.strictEqual(r.status, 1, `${bad} ${args}: ${r.stdout}`);
      assert.match(r.stderr, /^\S+:\d+: uninstall error: .*nothing deleted.*run `?factory-upgrade`? first/, String(bad));
      assert.strictEqual(r.stdout, '');
      assert.deepStrictEqual(snapshot(dir), before, 'nothing deleted or changed: ' + bad);
    }
  }
});

test('F8.3 uninstall without --yes prints the plan and deletes nothing', () => {
  const copy = makeCopy();
  const dir = installed(copy);
  fs.appendFileSync(path.join(dir, SKILL), '\nmy own step\n');
  fs.rmSync(path.join(dir, 'specs/templates/PRODUCT.md'));
  const before = snapshot(dir);
  const r = uninstall(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(snapshot(dir), before, 'the plan deletes and changes nothing');
  const gone = ownedPaths(copy).filter((rel) => rel !== SKILL && rel !== 'specs/templates/PRODUCT.md');
  const [head, rest] = r.stdout.split('\nKeep, changed in the project (1):\n');
  assert.ok(rest !== undefined, r.stdout);
  assert.ok(head.includes(`\nDelete (${gone.length} unchanged factory files):\n` + gone.map((f) => '  ' + f + '\n').join('')), head);
  assert.ok(!head.includes('  ' + SKILL + '\n') && !r.stdout.includes('specs/templates/PRODUCT.md'));
  const [kept, also] = rest.split('\nAlso removed:\n');
  assert.strictEqual(kept, '  ' + SKILL + '\n');
  assert.match(also, /\.claude\/settings\.json: 8 factory hook entries, deny rule Edit\(\/specs\/journal\.jsonl\), status line\n/);
  assert.match(also, /AGENTS\.md: the factory sections \(`## Stack & commands` stays\)\n/);
  assert.match(also, /\.claude\/factory-manifest\.json\n/);
  assert.match(r.stdout, /nothing deleted/);
  assert.match(r.stdout, /uninstall --yes/);
});

test('F8.3 uninstall --yes deletes the unchanged manifest files, the hook entries, the deny rule and the manifest', () => {
  const copy = makeCopy();
  const dir = installed(copy);
  const owned = ownedPaths(copy);
  const before = snapshot(dir);
  assert.ok(hookCommands(readSettings(dir)).filter((c) => c.startsWith(HOOK)).length === 7, 'install added seven entries');
  const r = uninstall(dir, '--yes');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stderr, '');
  const after = snapshot(dir);
  for (const rel of owned) assert.ok(!(rel in after), 'deleted: ' + rel);
  assert.ok(!(MANIFEST in after), 'manifest deleted');
  for (const rel of Object.keys(before)) {
    if (owned.includes(rel) || [MANIFEST, SETTINGS, AGENTS].includes(rel)) continue;
    assert.strictEqual(after[rel], before[rel], 'kept: ' + rel);
  }
  // settings: every factory entry — the Stop entry of the deleted test-on-stop.sh too — and the deny rule are gone,
  // empty keys dropped
  assert.deepStrictEqual(readSettings(dir), {});
  for (const folder of ['.claude/skills', '.claude/agents', '.claude/hooks', 'specs/templates/factory-start']) {
    const there = fs.existsSync(path.join(dir, folder));
    assert.strictEqual(there, folder === 'specs/templates/factory-start', 'emptied folders are removed: ' + folder);
  }
  assert.ok(r.stdout.includes(`Deleted: ${owned.length} file(s)\n`), r.stdout);
  assert.match(r.stdout, /\.claude\/settings\.json: removed 8 factory hook entries, deny rule Edit\(\/specs\/journal\.jsonl\), status line\n/);
  assert.match(r.stdout, /\.claude\/factory-manifest\.json: deleted\n/);
  const again = uninstall(dir, '--yes'); // F8.7: the manifest is gone
  assert.strictEqual(again.status, 1);
  assert.deepStrictEqual(snapshot(dir), after);
});

test('F8.3 uninstall --yes removes the older entry forms and leaves settings that are not valid JSON untouched', () => {
  const copy = makeCopy();
  const dir = installed(copy);
  write(dir, SETTINGS, JSON.stringify({
    hooks: {
      Stop: [{ hooks: [OWN_HOOK, { type: 'command', command: HOOK }] }],
      Notification: [{ matcher: 'x', hooks: [{ type: 'command', command: HOOK + ' note' }] }],
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: HOOK + ' bash' }] }],
    },
    permissions: { deny: ['Edit(./specs/journal.jsonl)', DENY] },
  }));
  let r = uninstall(dir, '--yes');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(readSettings(dir), { hooks: { Stop: [{ hooks: [OWN_HOOK] }] } });
  assert.match(r.stdout, /settings\.json: removed 3 factory hook entries, deny rule/);

  const broken = installed(copy);
  write(broken, SETTINGS, '{"hooks": {,}\n');
  r = uninstall(broken, '--yes');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(fs.readFileSync(path.join(broken, SETTINGS), 'utf8'), '{"hooks": {,}\n');
  assert.match(r.stdout, /\.claude\/settings\.json: not valid JSON .*left untouched/);
  assert.ok(!fs.existsSync(path.join(broken, SKILL)) && !fs.existsSync(path.join(broken, MANIFEST)));

  const none = installed(copy);
  fs.rmSync(path.join(none, SETTINGS));
  r = uninstall(none, '--yes');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(none, SETTINGS)), 'no settings file is created');
});

test('F8.3 uninstall --yes run from the project\'s own runtime deletes that runtime and still reports', () => {
  const copy = makeCopy();
  const dir = installed(copy);
  const owned = ownedPaths(copy);
  const r = spawnSync(process.execPath, [path.join(dir, '.claude/hooks/factory.mjs'), 'uninstall', '--yes'],
    { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stderr, '');
  assert.ok(r.stdout.includes(`Deleted: ${owned.length} file(s)\n`), r.stdout);
  assert.match(r.stdout, /\.claude\/factory-manifest\.json: deleted\n$/);
  assert.ok(!fs.existsSync(path.join(dir, '.claude/hooks')), 'the runtime folder is gone');
  assert.ok(!fs.existsSync(path.join(dir, MANIFEST)));
});

test('F8.4 uninstall --yes keeps an own skill, an own hook entry, specs, code and README byte-identical', () => {
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  const own = {
    '.claude/skills/my-own/SKILL.md': '# mine\n', '.claude/skills/build/notes.md': 'my notes beside a factory skill\n',
    '.claude/hooks/my-hook.sh': '#!/bin/sh\n', 'specs/templates/my-template.md': '# mine\n',
    'specs/PRODUCT.md': '# PRODUCT\n\n- F1.1 x\n', 'specs/sources/idea.md': 'raw idea\n',
    [JOURNAL]: '{"ts":"2026-12-04T10:00:00Z","event":"transition","from":null,"to":"building","sha":null}\n',
    'src/main.go': 'package main\n', 'tests/main_test.go': 'package main\n', 'README.md': '# my product\n',
    '.gitignore': 'node_modules\n', 'package.json': '{}\n',
  };
  for (const [rel, text] of Object.entries(own)) write(dir, rel, text);
  write(dir, SETTINGS, JSON.stringify(OWN_SETTINGS, null, 2) + '\n');
  for (const args of [['install'], ['manifest', copy]]) assert.strictEqual(runFactory(args, { cwd: dir }).status, 0);
  const before = snapshot(dir);
  const m = readManifest(dir);
  for (const rel of Object.keys(own)) assert.ok(!(rel in m.files), 'never in the manifest: ' + rel);
  const r = uninstall(dir, '--yes');
  assert.strictEqual(r.status, 0, r.stderr);
  const after = snapshot(dir);
  const expected = { ...before };
  for (const rel of [...Object.keys(m.files), MANIFEST]) delete expected[rel];
  for (const rel of [SETTINGS, AGENTS]) { // the two merged files: checked below and in F8.6
    delete expected[rel];
    delete after[rel];
  }
  assert.deepStrictEqual(after, expected, 'only the manifest files and the manifest are gone');
  for (const [rel, text] of Object.entries({ ...own, 'specs/README.md': null })) {
    assert.strictEqual(sha256(fs.readFileSync(path.join(dir, rel))), before[rel], rel);
    if (text !== null) assert.strictEqual(fs.readFileSync(path.join(dir, rel), 'utf8'), text);
  }
  assert.deepStrictEqual(readSettings(dir), OWN_SETTINGS, 'own hook entries and permissions stay, nothing else');
});

test('F8.4 uninstall --yes never deletes a manifest path outside the project or outside the factory folders', () => {
  const copy = makeCopy();
  const dir = installed(copy);
  const outside = tempDir();
  write(outside, 'SKILL.md', 'outside\n');
  write(outside, 'far/file.md', 'far\n');
  write(dir, 'README.md', '# my product\n');
  write(dir, 'src/main.go', 'package main\n');
  fs.symlinkSync(outside, path.join(dir, '.claude/skills/linked'));
  fs.symlinkSync(path.join(outside, 'SKILL.md'), path.join(dir, '.claude/skills/link.md'));
  const up = path.relative(dir, path.join(outside, 'far/file.md')).split(path.sep).join('/');
  const m = readManifest(dir);
  const bad = {
    [up]: sha256('far\n'), [path.join(outside, 'far/file.md')]: sha256('far\n'),
    ['.claude/skills/../../' + up]: sha256('far\n'),
    '.claude/skills/linked/SKILL.md': sha256('outside\n'), '.claude/skills/link.md': sha256('outside\n'),
    'README.md': sha256('# my product\n'), 'src/main.go': sha256('package main\n'),
    'specs/README.md': sha256(fs.readFileSync(path.join(dir, 'specs/README.md'))),
  };
  write(dir, MANIFEST, JSON.stringify({ ...m, files: { ...m.files, ...bad } }));
  const before = snapshot(outside);
  const r = uninstall(dir, '--yes');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(snapshot(outside), before, 'nothing outside the project is touched');
  for (const rel of ['README.md', 'src/main.go', 'specs/README.md', '.claude/skills/link.md']) {
    assert.ok(fs.existsSync(path.join(dir, rel)), 'kept: ' + rel);
  }
  assert.ok(fs.lstatSync(path.join(dir, '.claude/skills/linked')).isSymbolicLink());
  const listed = r.stdout.split('\nNot deleted, outside the project or the factory folders (8):\n')[1];
  assert.ok(listed !== undefined, r.stdout);
  for (const rel of Object.keys(bad)) assert.ok(listed.includes('  ' + rel + '\n'), 'reported: ' + rel);
  assert.ok(!fs.existsSync(path.join(dir, SKILL)), 'the factory files are still deleted');
});

test('F8.5 uninstall --yes keeps a changed factory skill and lists it; a missing manifest file is ignored', () => {
  const copy = makeCopy();
  const dir = installed(copy);
  const owned = ownedPaths(copy);
  fs.appendFileSync(path.join(dir, SKILL), '\nmy own step\n');
  write(dir, 'FACTORY.md', '');
  fs.rmSync(path.join(dir, 'specs/templates/PRODUCT.md'));
  const changed = fs.readFileSync(path.join(dir, SKILL));
  const r = uninstall(dir, '--yes');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(fs.readFileSync(path.join(dir, SKILL)), changed, 'the changed skill is byte-identical');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'FACTORY.md'), 'utf8'), '');
  assert.ok(r.stdout.includes(`\nKept, changed in the project (2):\n  ${SKILL}\n  FACTORY.md\n`), r.stdout);
  assert.ok(r.stdout.includes(`Deleted: ${owned.length - 3} file(s)\n`), r.stdout);
  assert.ok(!r.stdout.includes('specs/templates/PRODUCT.md'));
  assert.deepStrictEqual(listFiles(path.join(dir, '.claude/skills')), ['build/SKILL.md'], 'its folder stays, the others go');
  assert.ok(!fs.existsSync(path.join(dir, MANIFEST)));
  assert.ok(!fs.existsSync(path.join(dir, 'blueprint.json')));
});

test('F8.6 uninstall --yes keeps only Stack & commands of an unchanged AGENTS.md', () => {
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  const agents = fs.readFileSync(path.join(copy, AGENTS), 'utf8');
  const stack = '## Stack & commands\n\n- Language / runtime: Go 1.23\n- Test: `go test ./...`\n- Board: local\n';
  write(dir, AGENTS, rules(agents).trimEnd() + '\n\n' + stack);
  for (const args of [['install'], ['manifest', copy]]) assert.strictEqual(runFactory(args, { cwd: dir }).status, 0);
  assert.strictEqual(typeof readManifest(dir).agents_rules, 'string');
  const plan = uninstall(dir);
  assert.match(plan.stdout, /AGENTS\.md: the factory sections \(`## Stack & commands` stays\)\n/);
  assert.ok(fs.readFileSync(path.join(dir, AGENTS), 'utf8').includes('## Rules'), 'the plan changes nothing');
  const r = uninstall(dir, '--yes');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(fs.readFileSync(path.join(dir, AGENTS), 'utf8'), '# AGENTS.md\n\n' + stack);
  assert.match(r.stdout, /AGENTS\.md: kept only `## Stack & commands`\n/);
});

test('F8.6 uninstall --yes keeps a changed AGENTS.md whole and lists it', () => {
  const copy = makeCopy();
  const agents = fs.readFileSync(path.join(copy, AGENTS), 'utf8');
  // the rules changed after the manifest was written · changed before it (agents_rules: null)
  for (const when of ['after', 'before']) {
    const dir = makeInstalled(copy);
    const mine = agents.replace('## Rules', '## Rules\n\n0. My own rule.');
    assert.notStrictEqual(mine, agents);
    if (when === 'before') write(dir, AGENTS, mine);
    for (const args of [['install'], ['manifest', copy]]) assert.strictEqual(runFactory(args, { cwd: dir }).status, 0);
    if (when === 'after') write(dir, AGENTS, mine);
    assert.strictEqual(readManifest(dir).agents_rules === null, when === 'before');
    assert.match(uninstall(dir).stdout, /AGENTS\.md: kept — changed in the project\n/, when);
    const r = uninstall(dir, '--yes');
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(fs.readFileSync(path.join(dir, AGENTS), 'utf8'), mine, when);
    assert.match(r.stdout, /AGENTS\.md: kept — changed in the project\n/, when);
    assert.ok(!fs.existsSync(path.join(dir, SKILL)));
  }
});

const STOP_HOOK = '.claude/hooks/test-on-stop.sh';
const STOP_ENTRY = { type: 'command', command: '"$CLAUDE_PROJECT_DIR"/' + STOP_HOOK, timeout: 300 };

test('F8.3 uninstall removes the hook entry of a factory hook file it deletes; a kept hook file keeps its entry', () => {
  const copy = makeCopy();
  // test-on-stop.sh unchanged: it is deleted, so its Stop entry goes too — in the plan and with --yes
  const dir = installed(copy);
  assert.ok(STOP_HOOK in readManifest(dir).files, 'test-on-stop.sh is a factory file');
  assert.ok(hookCommands(readSettings(dir)).includes(STOP_ENTRY.command), 'the copy registers it on Stop');
  assert.match(uninstall(dir).stdout, /\.claude\/settings\.json: 8 factory hook entries, deny rule/);
  let r = uninstall(dir, '--yes');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(dir, STOP_HOOK)));
  assert.deepStrictEqual(hookCommands(readSettings(dir)), [], 'no entry calls a deleted hook file');
  assert.match(r.stdout, /\.claude\/settings\.json: removed 8 factory hook entries, deny rule/);

  // test-on-stop.sh changed by the developer: the file is kept, so is its entry; an own hook entry always stays
  const kept = installed(copy);
  fs.appendFileSync(path.join(kept, STOP_HOOK), '\n# my own check\n');
  const settings = readSettings(kept);
  settings.hooks.Stop.push({ hooks: [OWN_HOOK] });
  write(kept, SETTINGS, JSON.stringify(settings, null, 2) + '\n');
  assert.match(uninstall(kept).stdout, /\.claude\/settings\.json: 7 factory hook entries, deny rule/);
  r = uninstall(kept, '--yes');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(kept, STOP_HOOK)));
  assert.deepStrictEqual(readSettings(kept), { hooks: { Stop: [{ hooks: [STOP_ENTRY] }, { hooks: [OWN_HOOK] }] } });
  assert.match(r.stdout, /\.claude\/settings\.json: removed 7 factory hook entries, deny rule/);
});

test('F8.3 uninstall refuses a manifest path with a NUL byte and reports it, no stack trace', () => {
  const copy = makeCopy();
  const dir = installed(copy);
  const m = readManifest(dir);
  const bad = ['.claude/skills/a\u0000b.md', '.claude/skills/a\u0000/SKILL.md'];
  write(dir, MANIFEST, JSON.stringify({ ...m, files: { ...m.files, [bad[0]]: sha256('x'), [bad[1]]: sha256('x') } }));
  for (const args of [[], ['--yes']]) {
    const r = uninstall(dir, ...args);
    assert.strictEqual(r.status, 0, `${args}: ${r.stderr}`);
    assert.strictEqual(r.stderr, '', String(args));
    assert.ok(r.stdout.includes('\nNot deleted, outside the project or the factory folders (2):\n'
      + bad.map((rel) => '  ' + rel + '\n').join('')), JSON.stringify(r.stdout));
  }
  assert.ok(!fs.existsSync(path.join(dir, SKILL)) && !fs.existsSync(path.join(dir, MANIFEST)), 'the rest is uninstalled');
});

test('F8.3 uninstall plan lists what it leaves as is under its own heading, not under "Also removed"', () => {
  const copy = makeCopy();
  const dir = installed(copy);
  write(dir, SETTINGS, JSON.stringify(OWN_SETTINGS, null, 2) + '\n'); // no factory entry
  fs.appendFileSync(path.join(dir, AGENTS), '\n## Mine\n\nown section\n');
  const r = uninstall(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes('\nAlso removed:\n  .claude/factory-manifest.json\n\nLeft as is (2):\n'
    + '  .claude/settings.json: no factory entries\n  AGENTS.md: kept — changed in the project\n\nRun `'), r.stdout);
  for (const line of r.stdout.split('\n')) {
    assert.ok(line === '' || line.startsWith('  ') || /^(Uninstall plan for .*|[A-Z][^:]*( \(\d+[^)]*\))?:|Run `.*)$/.test(line),
      'a heading or an indented item: ' + JSON.stringify(line));
  }
});

test('F8.3 uninstall --yes leaves no temp file when settings.json or AGENTS.md cannot be replaced', () => {
  const copy = makeCopy();
  const dir = installed(copy);
  const preload = path.join(tempDir(), 'fail-rename.cjs'); // the write succeeds, the rename fails
  fs.writeFileSync(preload, 'require("node:fs").renameSync = () => {\n'
    + '  throw Object.assign(new Error("EXDEV: simulated rename failure"), { code: "EXDEV", errno: -18 });\n};\n');
  const before = snapshot(dir);
  const r = runFactory(['uninstall', '--yes'], { cwd: dir, env: { NODE_OPTIONS: '--require ' + JSON.stringify(preload) } });
  assert.doesNotMatch(r.stderr, /\n\s+at /, 'no stack trace: ' + r.stderr);
  const after = snapshot(dir);
  for (const rel of [SETTINGS, AGENTS]) {
    assert.ok(!fs.existsSync(path.join(dir, rel + '.tmp')), 'no temp file left: ' + rel + '.tmp');
    assert.strictEqual(after[rel], before[rel], 'untouched: ' + rel);
  }
  assert.match(r.stdout, /\.claude\/settings\.json: EXDEV: simulated rename failure — left untouched/);
  assert.match(r.stdout, /AGENTS\.md: kept — EXDEV: simulated rename failure\n/);
});

test('F8.5 uninstall --yes keeps a manifest file replaced by a link inside the project and lists it as changed', () => {
  const copy = makeCopy();
  const dir = installed(copy);
  write(dir, 'docs/my-skill.md', '# mine\n');
  fs.rmSync(path.join(dir, SKILL));
  fs.symlinkSync(path.join(dir, 'docs/my-skill.md'), path.join(dir, SKILL));
  fs.rmSync(path.join(dir, 'FACTORY.md'));
  fs.symlinkSync(path.join(dir, 'nowhere.md'), path.join(dir, 'FACTORY.md')); // a dangling link: kept and listed too
  for (const [args, title] of [[[], 'Keep'], [['--yes'], 'Kept']]) {
    const r = uninstall(dir, ...args);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes(`\n${title}, changed in the project (2):\n  ${SKILL}\n  FACTORY.md\n`), r.stdout);
    assert.doesNotMatch(r.stdout, /outside the project/);
    for (const rel of [SKILL, 'FACTORY.md']) assert.ok(fs.lstatSync(path.join(dir, rel)).isSymbolicLink(), 'the link stays: ' + rel);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'docs/my-skill.md'), 'utf8'), '# mine\n');
  }
});

/** mulberry32: a seeded PRNG → () => [0, 1). */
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

test('F8.4 property: uninstall --yes removes exactly the unchanged manifest files (100 generated projects)', () => {
  const rand = prng(8004);
  const int = (n) => Math.floor(rand() * n);
  const pick = (list) => list[int(list.length)];
  const NAMES = ['build', 'verify', 'brief', 'deploy', 'my-own', 'x'];
  const FACTORY_RULES = '# AGENTS.md\n\nintro\n\n## Rules\n\n1. One.\n\n';
  const STACK = '## Stack & commands\n\n- Test: `make test`\n';
  for (let n = 0; n < 100; n++) {
    // the factory copy: a random set of owned files
    const factory = { 'blueprint.json': fs.readFileSync(path.join(REPO, 'blueprint.json'), 'utf8') };
    for (const rel of ['FACTORY.md', 'CLAUDE.md']) if (rand() < 0.7) factory[rel] = `${rel} ${n}\n`;
    for (let i = 1 + int(5); i > 0; i--) {
      const rel = pick([`.claude/skills/${pick(NAMES)}/${pick(['SKILL.md', 'brief.md'])}`,
        `.claude/hooks/${pick(['factory.sh', 'factory.mjs', 'factory/io.mjs', 'factory/hook.mjs'])}`,
        `specs/templates/${pick(['PRODUCT.md', 'tasks.md', 'factory-start/SKILL.md'])}`]);
      factory[rel] = `factory ${rel} ${int(1000)}\n`;
    }
    const copy = tempDir();
    for (const [rel, text] of Object.entries(factory)) write(copy, rel, text);
    write(copy, AGENTS, FACTORY_RULES + '## Stack & commands\n\n- Test: TODO\n');
    // the project: the factory files, own files beside them, own settings, AGENTS.md with its own Stack & commands
    const dir = makeProject({ stage: 'building' });
    copyTree(copy, dir);
    const own = { 'README.md': `# product ${n}\n`, 'src/app.js': `// ${int(1000)}\n`, 'specs/PRODUCT.md': '# P\n' };
    for (let i = int(5); i > 0; i--) {
      const rel = pick([`.claude/skills/${pick(NAMES)}/own-${int(3)}.md`, `.claude/hooks/own-${int(3)}.sh`,
        `specs/templates/own-${int(3)}.md`, `specs/sources/s${int(3)}.md`, `src/f${int(3)}.js`, JOURNAL]);
      if (!(rel in factory)) own[rel] = `own ${int(1000)}\n`;
    }
    for (const [rel, text] of Object.entries(own)) write(dir, rel, text);
    const settings = pick([null, OWN_SETTINGS, { permissions: { allow: ['Bash(ls)'] } }, { hooks: { Stop: [{ hooks: [OWN_HOOK] }] } }]);
    if (settings) write(dir, SETTINGS, JSON.stringify(settings));
    const agents = pick(['unchanged', 'changed', 'none']);
    if (agents === 'none') fs.rmSync(path.join(dir, AGENTS));
    else write(dir, AGENTS, FACTORY_RULES + (agents === 'changed' ? '## Mine\n\nown section\n\n' : '') + STACK);
    for (const rel of Object.keys(factory)) if (rand() < 0.15) write(dir, rel, 'changed before the manifest\n');
    for (const args of [['install'], ['manifest', copy]]) assert.strictEqual(runFactory(args, { cwd: dir }).status, 0);
    const recorded = Object.keys(readManifest(dir).files);
    // after the manifest: some recorded files change, some go missing
    const changed = [];
    for (const rel of recorded) {
      const roll = rand();
      if (roll < 0.2) {
        fs.appendFileSync(path.join(dir, rel), 'changed after the manifest\n');
        changed.push(rel);
      } else if (roll < 0.3) fs.rmSync(path.join(dir, rel));
    }
    const before = snapshot(dir);
    const r = uninstall(dir, '--yes');
    const after = snapshot(dir);
    const expected = { ...before };
    for (const rel of recorded) if (!changed.includes(rel)) delete expected[rel];
    delete expected[MANIFEST];
    if (agents === 'unchanged') expected[AGENTS] = sha256('# AGENTS.md\n\n' + STACK);
    const settingsAfter = SETTINGS in after ? readSettings(dir) : null;
    delete expected[SETTINGS];
    delete after[SETTINGS];
    const input = `project ${n}: ${JSON.stringify({ factory: Object.keys(factory), own: Object.keys(own), recorded, changed, settings, agents })}`;
    assert.strictEqual(r.status, 0, input + '\n' + r.stderr);
    assert.deepStrictEqual(after, expected, input);
    assert.deepStrictEqual(settingsAfter, settings || {}, input);
    for (const rel of changed) assert.ok(r.stdout.includes('  ' + rel + '\n'), `changed file listed: ${rel} · ${input}`);
  }
});

// --- the skills: factory-remove (F8.2), factory-start / factory-upgrade write the manifest (F8.1), F8 e2e ---

const readRepo = (rel) => fs.readFileSync(repoPath(rel), 'utf8');

/** The ```bash blocks of a skill template, in order; `from` = only those after that heading. */
function bashBlocks(skill, from) {
  let text = readRepo(`specs/templates/${skill}/SKILL.md`);
  if (from) {
    const at = text.indexOf('\n' + from);
    assert.ok(at >= 0, `${skill} has \`${from}\``);
    const end = text.indexOf('\n## ', at + 1);
    text = text.slice(at, end < 0 ? undefined : end);
  }
  return [...text.matchAll(/```bash\n([\s\S]*?)```/g)].map((m) => m[1]);
}

/** The one block of `blocks` that holds every string of `has`. */
function pick(blocks, what, ...has) {
  const found = blocks.filter((b) => has.every((s) => b.includes(s)));
  assert.strictEqual(found.length, 1, `one bash block for ${what}, got ${found.length}`);
  return found[0];
}

const sh = (script, { cwd, env } = {}) => spawnSync('sh', ['-c', script], { cwd, env: { ...process.env, ...env }, encoding: 'utf8' });

/** A git repo of the factory copy: what `git archive HEAD` of FACTORY_DIR extracts. */
function factoryRepo() {
  const dir = makeCopy();
  const r = sh('git init -q && git add -A && git -c user.name=test -c user.email=test@example.invalid -c commit.gpgsign=false '
    + 'commit -q -m init', { cwd: dir });
  assert.strictEqual(r.status, 0, r.stderr);
  return dir;
}

/** A new project made by the factory-start scaffold block for a new folder. */
function started(factory) {
  const project = path.join(tempDir(), 'my-app');
  const block = pick(bashBlocks('factory-start', '## 4. Scaffold'), 'a new folder', 'git archive', 'mkdir -p <project>');
  const r = sh(block.split('<project>').join(project), { cwd: path.dirname(project), env: { FACTORY_DIR: factory } });
  assert.strictEqual(r.status, 0, r.stderr);
  return project;
}

/** Run a factory-remove block in the project, as the skill does: `plan` (no --yes) or `confirmed` (--yes). */
function removeStep(dir, step) {
  const blocks = bashBlocks('factory-remove').filter((b) => b.includes('factory.mjs uninstall')
    && b.includes('--yes') === (step === 'confirmed'));
  assert.strictEqual(blocks.length, 1, `one factory-remove bash block for the ${step} step, got ${blocks.length}`);
  return sh(blocks[0], { cwd: dir });
}

test('F8.2 factory-remove shows the uninstall plan, asks once, and deletes only after the user confirms', () => {
  const text = readRepo('specs/templates/factory-remove/SKILL.md');
  const plan = text.indexOf('factory.mjs uninstall\n');
  const ask = text.indexOf('AskUserQuestion', plan);
  const yes = text.indexOf('factory.mjs uninstall --yes');
  assert.ok(plan >= 0, 'the plan: `factory.mjs uninstall` without --yes');
  assert.ok(ask > plan, 'one question after the plan');
  assert.ok(yes > ask, '`uninstall --yes` only after the question');
  assert.strictEqual(text.split('uninstall --yes').length - 1, 1, '--yes is run in one place only');
  assert.match(text.slice(ask, yes), /cancel[^\n]*nothing (is )?deleted/i, 'cancel → nothing deleted');
  assert.strictEqual(text.split(/AskUserQuestion|\bask:/).length - 1, 1, 'the user is asked once');
  assert.ok(!/git commit/.test(text), 'no commit step: the skill only removes');

  // the plan block deletes nothing; the confirm block deletes the unchanged factory files
  const copy = makeCopy();
  const dir = installed(copy);
  const before = snapshot(dir);
  const p = removeStep(dir, 'plan');
  assert.strictEqual(p.status, 0, p.stderr);
  assert.match(p.stdout, /\nDelete \(\d+ unchanged factory files\):\n/);
  assert.deepStrictEqual(snapshot(dir), before, 'the plan deletes nothing');
  const y = removeStep(dir, 'confirmed');
  assert.strictEqual(y.status, 0, y.stderr);
  assert.ok(!fs.existsSync(path.join(dir, 'blueprint.json')) && !fs.existsSync(path.join(dir, MANIFEST)));
});

test('F8.1 factory-start writes the manifest of the files it copied; the global skills are not copied', () => {
  const factory = factoryRepo();
  const project = started(factory);
  const files = readManifest(project).files;
  const expected = ownedPaths(factory).filter((rel) => fs.existsSync(path.join(project, rel)));
  assert.deepStrictEqual(Object.keys(files).sort(), expected.sort());
  for (const rel of ['blueprint.json', '.claude/hooks/factory.mjs', '.claude/hooks/factory/io.mjs', SKILL]) {
    assert.strictEqual(files[rel], sha256(fs.readFileSync(path.join(project, rel))), rel);
  }
  for (const skill of ['factory-start', 'factory-upgrade', 'factory-remove']) {
    assert.ok(!fs.existsSync(path.join(project, 'specs/templates', skill)), skill + ' is a global skill: not copied');
  }

  // an existing folder: the project's own file that collides is kept and not recorded
  const existing = tempDir();
  write(existing, 'FACTORY.md', '# mine\n');
  write(existing, 'src/main.js', '// mine\n');
  const blocks = bashBlocks('factory-start', '## 4. Scaffold');
  const steps = [pick(blocks, 'unpack', 'git archive', 'mktemp -d'), pick(blocks, 'copy', 'rsync', 'factory.mjs install')];
  const r = sh(steps.join('\n').split('<project>').join(existing), { cwd: existing, env: { FACTORY_DIR: factory } });
  assert.strictEqual(r.status, 0, r.stderr);
  const got = readManifest(existing).files;
  assert.ok(!('FACTORY.md' in got), 'the project\'s own FACTORY.md is not recorded');
  assert.strictEqual(got['blueprint.json'], sha256(fs.readFileSync(path.join(existing, 'blueprint.json'))));
  assert.ok(!('src/main.js' in got));
});

test('F8.1 factory-upgrade writes the manifest from the factory commit it applied', () => {
  const copy = makeCopy();
  const dir = makeInstalled(copy);
  fs.appendFileSync(path.join(dir, SKILL), '\nkept mine\n');
  const block = pick(bashBlocks('factory-upgrade', '## 5. Runtime'), 'install, migrate, manifest', 'factory.mjs install',
    'factory.mjs manifest');
  const r = sh(`T=${JSON.stringify(copy)}\n` + block, { cwd: dir });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const files = readManifest(dir).files;
  assert.strictEqual(files['blueprint.json'], sha256(fs.readFileSync(path.join(dir, 'blueprint.json'))));
  assert.ok(!(SKILL in files), 'a factory file kept as the project\'s (Keep mine) is not recorded');
});

test('F8 e2e factory-start, then /factory-remove: an own skill and a changed factory skill stay, the report lists the changed one', () => {
  const factory = factoryRepo();
  const project = started(factory);
  write(project, '.claude/skills/mine/SKILL.md', '# my own skill\n');
  fs.appendFileSync(path.join(project, SKILL), '\nmy own step\n');
  write(project, 'src/app.js', 'console.log("app");\n');
  write(project, 'specs/PRODUCT.md', '# Product\n');
  const owned = Object.keys(readManifest(project).files);
  const keep = Object.fromEntries(['.claude/skills/mine/SKILL.md', SKILL, 'src/app.js', 'specs/PRODUCT.md']
    .map((rel) => [rel, fs.readFileSync(path.join(project, rel), 'utf8')]));

  const plan = removeStep(project, 'plan');
  assert.strictEqual(plan.status, 0, plan.stderr);
  assert.ok(plan.stdout.includes(`\nKeep, changed in the project (1):\n  ${SKILL}\n`), plan.stdout);
  assert.ok(!plan.stdout.includes('skills/mine'), 'an own skill is not in the plan');

  const run = removeStep(project, 'confirmed');
  assert.strictEqual(run.status, 0, run.stderr);
  assert.ok(run.stdout.includes(`\nKept, changed in the project (1):\n  ${SKILL}\n`), run.stdout);
  for (const [rel, text] of Object.entries(keep)) assert.strictEqual(fs.readFileSync(path.join(project, rel), 'utf8'), text, rel);
  for (const rel of owned.filter((r) => r !== SKILL)) assert.ok(!fs.existsSync(path.join(project, rel)), 'deleted: ' + rel);
  assert.ok(!fs.existsSync(path.join(project, MANIFEST)));
  const settings = fs.existsSync(path.join(project, SETTINGS)) ? readSettings(project) : {};
  assert.ok(!hookCommands(settings).some((c) => c.startsWith(HOOK)), 'no factory hook entry is left');
});
