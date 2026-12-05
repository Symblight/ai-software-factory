'use strict';
/**
 * Shared test helpers (tests/*.test.cjs). Everything runs in temp dirs outside the repo — never
 * against this repo's own specs, journal or settings. Temp dirs are removed on process exit.
 * The tests read no spec artifact of the factory itself (specs/*.md, specs/sources/): hook payloads
 * and sample specs are in tests/fixtures/. Read from the repo: blueprint.json, .claude/**, the docs
 * (FACTORY.md, AGENTS.md, README.md) and specs/templates/**.
 *
 * Runtime under test: env FACTORY_HOOKS_DIR (default: <repo>/.claude/hooks) — point it at a broken
 * copy of the hooks folder to prove the tests can fail. Env FACTORY_REPO_DIR (default: the folder
 * above tests/) does the same for the tests that read the repo's blueprint, skills and docs.
 *
 * REPO, HOOKS_DIR, STAGES            repo root · runtime folder · README stage names, in order
 * tempDir()                          → a new empty temp dir (real path)
 * makeProject({stage, statuses, files, blueprint, git})  → project dir
 *     stage      README stage in bold (default 'idea'); null → no specs/README.md (not a project)
 *     statuses   {'PRODUCT.md': 'confirmed', …} — README artifact table; others stay `—`
 *     files      {'specs/PRODUCT.md': '<text>' | true} — true = the sample tests/fixtures/<file name>
 *     blueprint  undefined → copy of the repo's blueprint.json · object → JSON of it ·
 *                string → written as is (e.g. invalid JSON) · false → no blueprint.json
 *     git        true → `git init` + one commit of everything (HEAD exists)
 * writeReadme(dir, {stage, statuses}) → rewrite specs/README.md (a stage change mid-test)
 * loadEvent(name, overrides)         → payload of tests/fixtures/events/<name>.json (observed
 *                                      Claude Code hook events, ids and paths scrubbed), shallow-
 *                                      merged with overrides (pass `cwd`: the project dir)
 * runHook(mode, payload | Buffer | string, {cwd, direct, env})  → {status, stdout, stderr, json}
 *     via `sh factory.sh <mode>`; direct: true → `node factory.mjs hook <mode>`; mode '' = none.
 *     An object payload is sent as JSON; a Buffer / string as raw bytes. cwd defaults to
 *     payload.cwd, else a new temp dir. json = parsed stdout, or null.
 * runFactory(args, {cwd, env, input}) → {status, stdout, stderr, json} of `node factory.mjs <args>`, input on stdin
 * readJournal(dir)                   → specs/journal.jsonl as objects ([] when missing)
 * cleanup()                          → remove the temp dirs now
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const REPO = path.resolve(process.env.FACTORY_REPO_DIR || path.join(__dirname, '..'));
const HOOKS_DIR = path.resolve(process.env.FACTORY_HOOKS_DIR || path.join(REPO, '.claude', 'hooks'));
const FIXTURES = path.join(__dirname, 'fixtures');
const STAGES = ['idea', 'briefed', 'tech-planned', 'tech-approved', 'tasked', 'building', 'verified', 'deployed', 'operating'];
const ARTIFACTS = ['IDEA.md', 'BUSINESS.md', 'PRODUCT.md', 'tech-overview.md', 'architecture.md', 'tech-review.md',
  'tasks.md', 'verify.md', 'deploy.md', 'operate.md'];

const dirs = [];

function tempDir() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'factory-test-')));
  dirs.push(dir);
  return dir;
}

function cleanup() {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
}
process.on('exit', cleanup);

function write(dir, rel, text) {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** specs/README.md in the real format: bold stage on the arrow line, the artifact table. */
function writeReadme(dir, { stage = 'idea', statuses = {} } = {}) {
  const line = STAGES.includes(stage)
    ? STAGES.map((s) => (s === stage ? '**' + s + '**' : s)).join(' → ')
    : STAGES.join(' → ') + ' → **' + stage + '**'; // a stage the factory does not know
  const rows = ARTIFACTS.map((a) => '| [' + a + '](' + a + ') | — | ' + (statuses[a] || '—') + ' |');
  write(dir, 'specs/README.md', ['# test project', '', '> One-liner: fixture', '', '## Stage', '', line, '',
    '- Metrics: —', '- Next operate: —', '- Human checks: —', '', '## Artifacts', '',
    '| Artifact | Answers | Status |', '|---|---|---|', ...rows, '',
    'Statuses: `—` not started · `draft` · `confirmed` · `skipped` · `outdated` (see `FACTORY.md`).', '',
    '## Decision log', '', '| Date | Decision | Where |', '|---|---|---|', ''].join('\n'));
}

function git(dir, args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('git ' + args.join(' ') + ': ' + r.stderr);
}

function makeProject({ stage = 'idea', statuses = {}, files = {}, blueprint, git: withGit = false } = {}) {
  const dir = tempDir();
  if (blueprint === undefined) fs.copyFileSync(path.join(REPO, 'blueprint.json'), path.join(dir, 'blueprint.json'));
  else if (blueprint !== false) write(dir, 'blueprint.json', typeof blueprint === 'string' ? blueprint : JSON.stringify(blueprint, null, 2));
  if (stage !== null) writeReadme(dir, { stage, statuses });
  for (const [rel, text] of Object.entries(files)) {
    write(dir, rel, text === true ? fs.readFileSync(path.join(FIXTURES, path.basename(rel))) : text);
  }
  if (withGit) {
    git(dir, ['init', '-q']);
    git(dir, ['add', '-A']);
    git(dir, ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
      'commit', '-q', '--allow-empty', '-m', 'init']);
  }
  return dir;
}

function loadEvent(name, overrides = {}) {
  const file = path.join(FIXTURES, 'events', name.replace(/\.json$/, '') + '.json');
  return { ...JSON.parse(fs.readFileSync(file, 'utf8')), ...overrides };
}

function run(command, args, { cwd, env, input } = {}) {
  const r = spawnSync(command, args, { cwd: cwd || tempDir(), env: { ...process.env, ...env }, input, encoding: 'utf8' });
  if (r.error) throw r.error;
  let json = null;
  try { json = JSON.parse(r.stdout); } catch (e) { /* not JSON */ }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

function runHook(mode, payload, { cwd, direct = false, env } = {}) {
  const raw = Buffer.isBuffer(payload) || typeof payload === 'string';
  const input = raw ? payload : JSON.stringify(payload);
  const modeArgs = mode ? [mode] : [];
  const where = cwd || (!raw && payload && payload.cwd) || undefined;
  return direct
    ? run(process.execPath, [path.join(HOOKS_DIR, 'factory.mjs'), 'hook', ...modeArgs], { cwd: where, env, input })
    : run('sh', [path.join(HOOKS_DIR, 'factory.sh'), ...modeArgs], { cwd: where, env, input });
}

function runFactory(args, { cwd, env, input } = {}) {
  return run(process.execPath, [path.join(HOOKS_DIR, 'factory.mjs'), ...args], { cwd, env, input });
}

function readJournal(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir, 'specs', 'journal.jsonl'), 'utf8'); } catch (e) { return []; }
  return text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

module.exports = { REPO, HOOKS_DIR, STAGES, tempDir, makeProject, writeReadme, loadEvent, runHook, runFactory, readJournal, cleanup };
