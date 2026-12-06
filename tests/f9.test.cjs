'use strict';
// F9 — the factory as the Claude Code plugin `sf` (specs/PRODUCT.md → F9).
// The repo root is the plugin; its hook wrapper and runtime run as subprocesses against temp projects.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { REPO, tempDir, makeProject, loadEvent, readJournal } = require('./helpers.cjs');

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(REPO, rel), 'utf8'));
const pluginHook = (mode, payload, cwd, env = {}) => spawnSync('sh', [path.join(REPO, 'hooks', 'factory.sh'), mode],
  { cwd, input: JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: REPO, ...env } });
const PLUGIN_VERSION = () => readJson('.claude-plugin/plugin.json').version;
/** A PreToolUse event of a file-edit tool on `file` in project `dir`. */
const editEvent = (dir, tool, file) => loadEvent('pre_tool_use_skill', { cwd: dir, tool_name: tool,
  tool_input: tool === 'Write' ? { file_path: file, content: '{}\n' } : { file_path: file, old_string: 'a', new_string: 'b' } });
const factory = (args, cwd) => spawnSync(process.execPath, [path.join(REPO, 'bin', 'factory'), ...args], { cwd, encoding: 'utf8' });

test('F9.1 plugin.json names `sf` with a semver version; the plugin holds every part; the repo is its marketplace', () => {
  const plugin = readJson('.claude-plugin/plugin.json');
  assert.strictEqual(plugin.name, 'sf');
  assert.match(plugin.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  for (const part of ['skills', 'agents', 'hooks/hooks.json', 'bin/factory', 'runtime/factory.mjs', 'templates', 'blueprint.json', 'FACTORY.md']) {
    assert.ok(fs.existsSync(path.join(REPO, part)), part);
  }
  assert.ok(fs.readdirSync(path.join(REPO, 'skills')).some((d) => fs.existsSync(path.join(REPO, 'skills', d, 'SKILL.md'))), 'a skill');
  assert.ok(fs.readdirSync(path.join(REPO, 'agents')).some((f) => f.startsWith('factory-') && f.endsWith('.md')), 'an agent');
  const market = readJson('.claude-plugin/marketplace.json');
  assert.strictEqual(market.name, 'spec-factory');
  assert.ok(market.owner && market.owner.name, 'owner.name');
  assert.deepStrictEqual(market.plugins.map((p) => [p.name, p.source]), [['sf', './']]);
});

test('F9.2 hooks.json runs factory.sh guard, bash and note from the plugin root on the factory events', () => {
  const hooks = readJson('hooks/hooks.json').hooks;
  const cmd = (mode) => `"\${CLAUDE_PLUGIN_ROOT}"/hooks/factory.sh ${mode}`;
  const entries = (event, matcher) => (hooks[event] || []).filter((e) => (e.matcher || undefined) === matcher)
    .flatMap((e) => e.hooks.map((h) => h.command));
  assert.deepStrictEqual(entries('UserPromptExpansion', undefined), [cmd('guard')]);
  assert.deepStrictEqual(entries('PreToolUse', 'Skill'), [cmd('guard')]);
  assert.deepStrictEqual(entries('PreToolUse', 'Bash'), [cmd('bash')]);
  assert.deepStrictEqual(entries('PostToolUse', 'AskUserQuestion|Edit|Write'), [cmd('note')]);
  for (const event of ['Stop', 'SubagentStop', 'SessionStart']) assert.deepStrictEqual(entries(event, undefined), [cmd('note')], event);
  assert.deepStrictEqual(entries('PreToolUse', 'Edit|Write|MultiEdit|NotebookEdit'), [cmd('guard')], 'F3.7 journal deny entry');
});

test('F9.2 a plugin hook takes the project from the event cwd, not from the process folder or the plugin root', () => {
  const dir = makeProject({ stage: 'idea' });
  const r = pluginHook('guard', loadEvent('user_prompt_expansion', { cwd: dir, prompt: '/build', command_name: 'build' }), tempDir());
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(JSON.parse(r.stdout).decision, 'block', r.stdout);
  assert.ok(readJournal(dir).some((l) => l.event === 'block'), 'the block is journaled in the event project');
});

test('F9.3 with no specs/README.md every factory hook does nothing: no block, no file written', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'notes.md'), 'own project\n');
  for (const [mode, name, extra] of [['guard', 'user_prompt_expansion', { prompt: '/build', command_name: 'build' }],
    ['bash', 'pre_tool_use_bash', { tool_input: { command: 'git push --force', description: 'x' } }], ['note', 'stop', {}],
    ['note', 'session_start', {}], ['note', 'subagent_stop', { hook_event_name: 'SubagentStop' }],
    ['note', 'post_tool_use_ask_user_question', {}],
    ['guard', 'pre_tool_use_skill', { tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'specs/journal.jsonl') } }]]) {
    const r = pluginHook(mode, loadEvent(name === 'subagent_stop' ? 'stop' : name, { cwd: dir, ...extra }), dir);
    assert.deepStrictEqual([r.status, r.stdout], [0, ''], mode);
  }
  assert.deepStrictEqual(fs.readdirSync(dir), ['notes.md']);
});

test('F9.4 a project without blueprint.json uses the plugin blueprint; `factory check` names which one it used', () => {
  const plain = makeProject({ stage: 'building', blueprint: false });
  const next = factory(['next', 'build'], plain);
  assert.strictEqual(next.status, 0, next.stderr);
  assert.match(next.stdout, /\/sf:verify/);
  assert.match(factory(['check'], plain).stdout, /blueprint\.json \(plugin\): ok/);
  const own = makeProject({ stage: 'building' });
  assert.match(factory(['check'], own).stdout, /blueprint\.json \(project\): ok/);
});

test('F3.7 a file-edit tool on specs/journal.jsonl is denied by the plugin hook; other files and other projects pass', () => {
  const dir = makeProject({ stage: 'building' });
  const journal = path.join(dir, 'specs', 'journal.jsonl');
  for (const tool of ['Edit', 'Write', 'MultiEdit']) {
    for (const file of [journal, 'specs/journal.jsonl', path.join(dir, 'specs', '.', 'journal.jsonl')]) {
      const before = fs.existsSync(journal) ? fs.readFileSync(journal, 'utf8') : '';
      const r = pluginHook('guard', editEvent(dir, tool, file), dir);
      assert.strictEqual(r.status, 2, `${tool} ${file}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /specs\/journal\.jsonl/, tool);
      assert.match(r.stderr, /append-only|only the factory hook/i, tool);
      // the hook's own block line is the only change: the journal is appended to, never rewritten
      assert.ok(fs.readFileSync(journal, 'utf8').startsWith(before), tool + ': earlier lines kept');
    }
  }
  for (const file of [path.join(dir, 'specs', 'PRODUCT.md'), path.join(dir, 'journal.jsonl'), path.join(tempDir(), 'specs/journal.jsonl')]) {
    const r = pluginHook('guard', editEvent(dir, 'Edit', file), dir);
    assert.deepStrictEqual([r.status, r.stdout], [0, ''], file + ': ' + r.stderr);
  }
});

test('F9.7 a session start with the plugin version outside .claude/factory.json warns once; inside, or no file, no warning', () => {
  const tmp = tempDir();
  const env = { TMPDIR: tmp };
  const v = PLUGIN_VERSION();
  const major = Number(v.split('.')[0]);
  const start = (dir, sid) => pluginHook('note', loadEvent('session_start', { cwd: dir, session_id: sid }), dir, env);
  const project = (range) => makeProject({ stage: 'building',
    files: range === null ? {} : { '.claude/factory.json': JSON.stringify({ plugin: 'sf', version: range }) + '\n' } });
  // outside: one systemMessage naming both versions, then silence for the same session
  const old = project(`^${major - 1}.0.0`);
  const first = start(old, 'sess-a');
  assert.strictEqual(first.status, 0, first.stderr);
  const msg = JSON.parse(first.stdout).systemMessage;
  assert.ok(msg.includes(v) && msg.includes(`^${major - 1}.0.0`), msg);
  assert.match(msg, /\.claude\/factory\.json/);
  assert.deepStrictEqual([start(old, 'sess-a').stdout], [''], 'warned once per session');
  assert.ok(start(old, 'sess-b').stdout.includes(v), 'a new session warns again');
  // inside the range, every range form
  for (const range of [`^${major}.0.0`, `${major}.x`, `>=${major}.0.0 <${major + 1}.0.0`, `~${v}`, v, '*', `^${major - 1}.0.0 || ^${major}.0.0`]) {
    const r = start(project(range), 'sess-in');
    assert.deepStrictEqual([r.status, r.stdout], [0, ''], range + ': ' + r.stdout);
  }
  for (const range of [`>${v}`, `<${v}`, `${major + 1}.x`]) assert.ok(start(project(range), 'sess-out-' + range).stdout.includes(v), range);
  // no factory.json → nothing
  assert.deepStrictEqual([start(project(null), 'sess-none').stdout], ['']);
  // a range it cannot read → one warning that names the file and the value
  for (const bad of ['not a range', 'x'.repeat(3)]) {
    const r = start(project(bad), 'sess-bad-' + bad.length);
    assert.match(JSON.parse(r.stdout).systemMessage, /\.claude\/factory\.json/);
  }
  const noKey = makeProject({ stage: 'building', files: { '.claude/factory.json': '{"plugin":"sf"}\n' } });
  assert.match(JSON.parse(start(noKey, 'sess-nokey').stdout).systemMessage, /has no `version`/);
  const broken = makeProject({ stage: 'building', files: { '.claude/factory.json': '{ "version": ' } });
  const rb = start(broken, 'sess-broken');
  assert.strictEqual(rb.status, 0);
  assert.match(JSON.parse(rb.stdout).systemMessage, /\.claude\/factory\.json/);
});

// --- F9.6 / F9.8: plugin names — `/sf:<stage>` typed, `sf:<stage>` Skill calls, `sf:factory-<name>` agents ---

const STAGE_COMMANDS = ['factory-start', 'discovery', 'brief', 'tech-plan', 'tech-review', 'backlog', 'build', 'verify', 'deploy',
  'operate', 'ticket', 'tickets', 'architecture', 'board', 'approve', 'repo'];
const docs = () => [...fs.readdirSync(path.join(REPO, 'skills')).flatMap((d) => fs.readdirSync(path.join(REPO, 'skills', d))
  .filter((f) => f.endsWith('.md')).map((f) => path.join('skills', d, f))), 'FACTORY.md', 'README.md',
  ...fs.readdirSync(path.join(REPO, 'agents')).map((f) => path.join('agents', f))];
const frontmatter = (text) => (/^---\n([\s\S]*?)\n---\n/.exec(text) || [, ''])[1];

test('F9.6 the guard reads plugin names: `/sf:build` typed and an `sf:build` Skill call are guarded, `/sf:board` is not', () => {
  const dir = makeProject({ stage: 'idea' });
  const typedSf = pluginHook('guard', loadEvent('user_prompt_expansion', { cwd: dir, prompt: '/sf:build', command_name: 'sf:build' }), dir);
  assert.strictEqual(JSON.parse(typedSf.stdout).decision, 'block', typedSf.stdout + typedSf.stderr);
  assert.match(JSON.parse(typedSf.stdout).reason, /^build blocked: /);
  const call = pluginHook('guard', loadEvent('pre_tool_use_skill', { cwd: dir, tool_input: { skill: 'sf:build' } }), dir);
  assert.strictEqual(JSON.parse(call.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const board = pluginHook('guard', loadEvent('user_prompt_expansion', { cwd: dir, prompt: '/sf:board', command_name: 'sf:board' }), dir);
  assert.deepStrictEqual([board.status, board.stdout], [0, '']);
  // an agent cannot approve a gate under the plugin name either (F3.1)
  const approve = pluginHook('guard', loadEvent('pre_tool_use_skill', { cwd: dir, tool_input: { skill: 'sf:approve', args: 'stack' } }), dir);
  assert.strictEqual(JSON.parse(approve.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

test('F9.6 skills and FACTORY.md name commands `/sf:<stage>` and agents `sf:factory-<name>`; `factory next` prints `/sf:`', () => {
  const bare = new RegExp(`(?<![\\w:./-])/(${STAGE_COMMANDS.join('|')})(?![\\w-])`);
  for (const rel of docs()) {
    const text = fs.readFileSync(path.join(REPO, rel), 'utf8');
    text.split('\n').forEach((line, i) => {
      assert.doesNotMatch(line, bare, `${rel}:${i + 1} names a command without sf:`);
      if (!line.startsWith('name: ')) { // an agent's own frontmatter name is bare; the plugin adds `sf:`
        assert.doesNotMatch(line, /(?<![\w:])factory-(task-reviewer|plan-reviewer|verifier|eval-author)\b(?!\.md)/, `${rel}:${i + 1} agent without sf:`);
      }
    });
  }
  const dir = makeProject({ stage: 'building' });
  const next = factory(['next', 'build'], dir);
  assert.match(next.stdout, /^(▶ )?\/sf:verify — /m, next.stdout);
});

test('F9.8 rare stages set disable-model-invocation: true; the stages an agent calls do not', () => {
  const hidden = (d) => /^disable-model-invocation: true$/m.test(frontmatter(fs.readFileSync(path.join(REPO, 'skills', d, 'SKILL.md'), 'utf8')));
  for (const d of ['discovery', 'deploy', 'operate', 'board', 'approve']) assert.ok(hidden(d), d + ' is user-only');
  for (const d of ['factory-start', 'brief', 'tech-plan', 'tech-review', 'backlog', 'build', 'verify', 'ticket']) assert.ok(!hidden(d), d);
});

test('F9 e2e a project from `factory init` runs on the plugin: `/sf:` stages guarded, agents denied, next names `/sf:`', () => {
  const dir = path.join(tempDir(), 'plugin-app');
  assert.strictEqual(factory(['init', dir], tempDir()).status, 0);
  const typedDeploy = pluginHook('guard', loadEvent('user_prompt_expansion', { cwd: dir, prompt: '/sf:deploy', command_name: 'sf:deploy' }), tempDir());
  assert.strictEqual(JSON.parse(typedDeploy.stdout).decision, 'block');
  const agentBuild = pluginHook('guard', loadEvent('pre_tool_use_skill', { cwd: dir, tool_input: { skill: 'sf:build' } }), tempDir());
  assert.strictEqual(JSON.parse(agentBuild.stdout).hookSpecificOutput.permissionDecision, 'deny');
  assert.match(factory(['next', 'factory-start'], dir).stdout, /\/sf:brief — /);
  assert.deepStrictEqual(readJournal(dir).map((l) => l.event), ['transition', 'block', 'block']);
});
