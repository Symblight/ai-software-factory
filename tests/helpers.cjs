'use strict';
/**
 * Shared test helpers (tests/*.test.cjs). Everything runs in temp dirs outside the repo — never
 * against this repo's own specs, journal or settings. Temp dirs are removed on process exit.
 * The tests read no spec artifact of the factory itself (specs/*.md, specs/sources/): hook payloads
 * and sample specs are in tests/fixtures/. Read from the repo: blueprint.json, .claude/**, the docs
 * (FACTORY.md, AGENTS.md, README.md) and specs/templates/**.
 *
 * Runtime under test: env FACTORY_HOOKS_DIR (default: <repo>/runtime, the plugin layout) — point it at a broken
 * copy of the runtime folder to prove the tests can fail; the sh wrapper is <dir>/factory.sh if present, else <repo>/hooks/factory.sh. Env FACTORY_REPO_DIR (default: the folder
 * above tests/) does the same for the tests that read the repo's blueprint, skills and docs.
 *
 * REPO, HOOKS_DIR, STAGES            repo root · runtime folder · README stage names, in order
 * repoRel(rel), repoPath(rel)       a factory file named by its v2 project path → its path in this repo (plugin layout)
 * v2Settings(text)                   this repo's .claude/settings.json in the v2 layout (what a v2 project holds)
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
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const REPO = path.resolve(process.env.FACTORY_REPO_DIR || path.join(__dirname, '..'));
const HOOKS_DIR = path.resolve(process.env.FACTORY_HOOKS_DIR || path.join(REPO, 'runtime'));
const WRAPPER = fs.existsSync(path.join(HOOKS_DIR, 'factory.sh')) ? path.join(HOOKS_DIR, 'factory.sh') : path.join(REPO, 'hooks', 'factory.sh');
const FIXTURES = path.join(__dirname, 'fixtures');
/** The plugin layout of this repo vs the v2 project layout the tests name: `.claude/skills/x` → `skills/x`,
 * `.claude/agents` → `agents`, `.claude/hooks/factory.sh` → `hooks/factory.sh`, `.claude/hooks/factory.mjs` and
 * `.claude/hooks/factory/` → `runtime/…`, `specs/templates/` → `templates/`. Other paths unchanged.
 * @param {string} rel @returns {string} the repo path of a factory file named by its v2 project path */
function repoRel(rel) {
  const map = [['.claude/skills', 'skills'], ['.claude/agents', 'agents'], ['.claude/hooks/factory.sh', 'hooks/factory.sh'],
    ['.claude/hooks/factory.mjs', 'runtime/factory.mjs'], ['.claude/hooks/factory', 'runtime/factory'], ['specs/templates', 'templates']];
  for (const [from, to] of map) if (rel === from || rel.startsWith(from + '/')) return to + rel.slice(from.length);
  return rel;
}
const repoPath = (rel) => path.join(REPO, repoRel(rel));
/** This repo's settings.json as a v2 project holds it: hook and status-line paths under .claude/hooks/. @param {string} text */
const v2Settings = (text) => text.split('/hooks/factory.sh').join('/.claude/hooks/factory.sh')
  .split('/runtime/factory.mjs').join('/.claude/hooks/factory.mjs');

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

/** A minimal PRODUCT.md for `approved: ['product']` when the test gives none. */
const PRODUCT_STUB = '# PRODUCT\n\n_v1 · type: app · size: standard_\n\n## Features\n\n- F1.1 THE SYSTEM SHALL print `hello`.\n';

/** A minimal tech-overview.md for `approved: ['stack']` when the test gives none. */
const TECH_STUB = '# Tech overview\n\n## Context\n\n- Runtime: Node.js · Storage: none\n\n## Components\n\n- cli — entry point\n';

/** The `bound` the runtime ties a gate's approval to now — the runtime's own computeBound, run in a child process
 * (the hooks are ES modules, this helper is CommonJS). @param {string} dir @param {string} gate @returns {string} */
function runtimeBound(dir, gate) {
  const rules = path.join(REPO, 'runtime', 'factory', 'rules.mjs');
  const script = `import(${JSON.stringify('file://' + rules)}).then(async (m) => {
    const bp = JSON.parse((await import('node:fs')).readFileSync(${JSON.stringify(path.join(dir, 'blueprint.json'))}, 'utf8'));
    const g = Object.values(bp.stages).map((s) => (s.gates || {})[${JSON.stringify(gate)}]).find(Boolean);
    process.stdout.write(String(m.computeBound(g, ${JSON.stringify(dir)})));
  });`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  if (r.status !== 0 || !r.stdout || r.stdout === 'null') throw new Error('runtimeBound ' + gate + ': ' + r.stderr + r.stdout);
  return r.stdout;
}

/** `approved`: hard gates to record as valid journal approvals — `product` (bound to the PRODUCT.md content, F3.3),
 * `stack` (bound to the tech-overview.md gate facts, F3.3; the bound comes from the runtime, never re-implemented). */
function makeProject({ stage = 'idea', statuses = {}, files = {}, blueprint, git: withGit = false, approved = [] } = {}) {
  const dir = tempDir();
  if (blueprint === undefined) fs.copyFileSync(path.join(REPO, 'blueprint.json'), path.join(dir, 'blueprint.json'));
  else if (blueprint !== false) write(dir, 'blueprint.json', typeof blueprint === 'string' ? blueprint : JSON.stringify(blueprint, null, 2));
  if (stage !== null) writeReadme(dir, { stage, statuses });
  for (const [rel, text] of Object.entries(files)) {
    write(dir, rel, text === true ? fs.readFileSync(path.join(FIXTURES, path.basename(rel))) : text);
  }
  if (approved.includes('product')) {
    const file = path.join(dir, 'specs', 'PRODUCT.md');
    if (!fs.existsSync(file)) write(dir, 'specs/PRODUCT.md', PRODUCT_STUB);
    const bound = 'sha256:' + crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const line = { ts: '2026-01-01T00:00:00Z', event: 'approval', stage: stage || 'idea', gate: 'product', bound };
    fs.appendFileSync(path.join(dir, 'specs', 'journal.jsonl'), JSON.stringify(line) + '\n');
  }
  if (approved.includes('stack')) {
    if (!fs.existsSync(path.join(dir, 'specs', 'tech-overview.md'))) write(dir, 'specs/tech-overview.md', TECH_STUB);
    const line = { ts: '2026-01-01T00:00:01Z', event: 'approval', stage: stage || 'idea', gate: 'stack', bound: runtimeBound(dir, 'stack') };
    fs.appendFileSync(path.join(dir, 'specs', 'journal.jsonl'), JSON.stringify(line) + '\n');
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
    : run('sh', [WRAPPER, ...modeArgs], { cwd: where, env, input });
}

function runFactory(args, { cwd, env, input } = {}) {
  return run(process.execPath, [path.join(HOOKS_DIR, 'factory.mjs'), ...args], { cwd, env, input });
}

function readJournal(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir, 'specs', 'journal.jsonl'), 'utf8'); } catch (e) { return []; }
  return text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

module.exports = { REPO, HOOKS_DIR, WRAPPER, repoRel, repoPath, v2Settings, STAGES, tempDir, makeProject, writeReadme, loadEvent, runHook, runFactory, readJournal, cleanup };
