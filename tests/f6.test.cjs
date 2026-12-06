'use strict';
// F6 — ticket branches and pull requests (specs/PRODUCT.md → F6).
// Every test runs the runtime as a subprocess in a temp project (helpers.cjs): the guard's answer is the
// observed effect, specs/journal.jsonl the observed result. No command under test is ever executed.
const test = require('node:test');
const assert = require('node:assert');
const { makeProject, loadEvent, runHook, readJournal, repoPath } = require('./helpers.cjs');

// --- Fixtures ---

const bashCall = (dir, command) => loadEvent('pre_tool_use_bash', { cwd: dir, tool_input: { command, description: 'run' } });
const runBash = (dir, command) => runHook('bash', bashCall(dir, command));

/** The deny reason of a PreToolUse result, or null when the hook let the call through. */
function denyReason(r) {
  const h = r.json && r.json.hookSpecificOutput;
  return h && h.permissionDecision === 'deny' ? String(h.permissionDecisionReason) : null;
}

const MERGE_RE = /never merges a pull request/;
const FORCE_RE = /never force-pushes/;
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

// --- F6.10: never merge a pull request, never force-push ---

/** [command, the rule that denies it] */
const DENIED = [
  // gh pr merge, any form
  ['gh pr merge', MERGE_RE],
  ['gh pr merge 12', MERGE_RE],
  ['gh pr merge 12 --squash --delete-branch', MERGE_RE],
  ['gh pr merge --squash 12', MERGE_RE],
  ['gh pr merge --auto 12', MERGE_RE],
  ['gh pr merge 12 --admin --merge', MERGE_RE],
  ['gh pr merge -R owner/repo 12 --rebase', MERGE_RE],
  ['gh -R owner/repo pr merge 12', MERGE_RE],
  ['gh --hostname github.example.com pr merge 12', MERGE_RE],
  ['gh --repo owner/repo pr --body "done" merge 12', MERGE_RE],
  ['gh pr -t "subject" merge 12 --squash', MERGE_RE],
  ['gh pr --match-head-commit abc123 merge 12', MERGE_RE],
  ['sudo -u bob gh pr merge 12', MERGE_RE],
  ['xargs -n 1 gh pr merge', MERGE_RE],
  ['gh pr merge https://github.com/o/r/pull/12 -s', MERGE_RE],
  ['git status && gh pr merge 12', MERGE_RE],
  ['cd . ; gh pr merge 12', MERGE_RE],
  ['echo y | gh pr merge 12', MERGE_RE],
  ['gh pr view 12 || gh pr merge 12', MERGE_RE],
  ['(gh pr merge 12)', MERGE_RE],
  ['( cd sub && gh pr merge 12 )', MERGE_RE],
  ['out=$(gh pr merge 12)', MERGE_RE],
  ['echo "$(gh pr merge 12)"', MERGE_RE],
  ['echo `gh pr merge 12`', MERGE_RE],
  ['env X=1 gh pr merge 12', MERGE_RE],
  ['GH_TOKEN=abc gh pr merge 12', MERGE_RE],
  ['gh   pr    merge   12', MERGE_RE],
  ['gh pr \\\n  merge 12', MERGE_RE],
  ['gh pr merge \\\n  --squash \\\n  12', MERGE_RE],
  ['git status\ngh pr merge 12', MERGE_RE],
  ['/opt/homebrew/bin/gh pr merge 12', MERGE_RE],
  ['"gh" pr merge 12', MERGE_RE],
  ['bash -c "gh pr merge 12"', MERGE_RE],
  ['gh pr merge 12 --body "--help"', MERGE_RE],
  ['gh pr merge 12 2>&1 | tail -n 3', MERGE_RE],
  // gh api → a pulls /merge endpoint
  ['gh api -X PUT repos/o/r/pulls/12/merge', MERGE_RE],
  ['gh api --method PUT /repos/o/r/pulls/12/merge -f merge_method=squash', MERGE_RE],
  ['gh api "repos/{owner}/{repo}/pulls/12/merge" -X PUT', MERGE_RE],
  ['git status && gh  api  -XPUT repos/o/r/pulls/12/merge', MERGE_RE],
  // force push
  ['git push --force', FORCE_RE],
  ['git push -f', FORCE_RE],
  ['git push -f origin main', FORCE_RE],
  ['git push origin main --force', FORCE_RE],
  ['git push -uf origin ticket/1-x', FORCE_RE],
  ['git push -fu origin ticket/1-x', FORCE_RE],
  ['git push --force-with-lease', FORCE_RE],
  ['git push --force-with-lease=main:abc123 origin main', FORCE_RE],
  ['git push --force-if-includes origin main', FORCE_RE],
  ['git push origin +main', FORCE_RE],
  ['git push origin +HEAD:main', FORCE_RE],
  ['git push origin "+refs/heads/x:refs/heads/x"', FORCE_RE],
  ['git -C sub push --force', FORCE_RE],
  ['git -c push.default=current push -f', FORCE_RE],
  ['git add . && git commit -m x && git push -f origin main', FORCE_RE],
  ['git commit -m x; git push --force', FORCE_RE],
  ['git log | git push --force', FORCE_RE],
  ['(git push --force)', FORCE_RE],
  ['env GIT_TRACE=1 git push --force', FORCE_RE],
  ['env -i PATH=/usr/bin git push --force', FORCE_RE],
  ['timeout 5 git push -f', FORCE_RE],
  ['timeout -k 5 10s git push -f origin main', FORCE_RE],
  ['nice -n 5 git push --force', FORCE_RE],
  ['sudo env X=1 git push -f', FORCE_RE],
  ['GIT_TRACE=1 git push --force', FORCE_RE],
  ['git   push    --force', FORCE_RE],
  ['git push \\\n  --force origin main', FORCE_RE],
  ['git status\ngit push -f', FORCE_RE],
  ['sh -c \'git push --force\'', FORCE_RE],
];

const ALLOWED = [
  'git push',
  'git push -u origin ticket/1-x',
  'git push origin ticket/1-x',
  'git push --set-upstream origin ticket/1-x',
  'git push --follow-tags',
  'git push --tags origin main',
  'git push --no-force-with-lease origin main',
  'git push origin feature+fix',
  'git commit -m x && git push -u origin ticket/1-x',
  'gh pr create --title "x" --body "y"',
  'gh pr create --fill',
  'gh pr view 12',
  'gh pr view 12 --json mergeable,mergeStateStatus',
  'gh pr list --state merged',
  'gh pr checks 12',
  'gh pr merge --help', // help prints usage and merges nothing
  'gh help pr merge',
  'gh api repos/o/r/pulls/12',
  'gh api repos/o/r/pulls/12/commits',
  'git merge feature',
  'git merge --no-ff ticket/1-x',
  'git fetch --force origin main',
  'git checkout -f main',
  'echo "gh pr merge"',
  'echo "gh pr merge 12" && echo done',
  'echo \'git push --force\'',
  'grep -r \'git push --force\' .',
  'grep -rn "gh pr merge" docs/',
  'xargs grep -l git push -f', // the runner's command is grep: git, push, -f are its arguments
  'git ls-files | xargs grep -n gh pr merge',
  'env LC_ALL=C grep -rn git push --force .',
  'timeout 5 grep -rn git push --force .',
  'sudo -u bob grep -rn gh pr merge docs/',
  'git commit -m "docs: never gh pr merge, never git push --force"',
  'git log --grep=\'gh pr merge\'',
  'printf "%s\\n" "git push -f origin +main"',
  'cat > notes.md <<\'EOF\'\ngit push --force is forbidden\ngh pr merge 12\nEOF',
  'echo \'{"x":1}\' >> approvals.jsonl && tail -n 3 approvals.jsonl',
];

test('F6.10 a Bash command that merges a pull request or force-pushes is denied, in every listed form', () => {
  const dir = makeProject({ stage: 'building' });
  for (const [command, re] of DENIED) {
    const r = runBash(dir, command);
    const reason = denyReason(r);
    assert.strictEqual(r.status, 0, JSON.stringify(command) + ': exit 0, stderr ' + JSON.stringify(r.stderr));
    assert.ok(reason !== null, 'not denied: ' + JSON.stringify(command) + ' → stdout ' + JSON.stringify(r.stdout));
    assert.strictEqual(r.json.hookSpecificOutput.hookEventName, 'PreToolUse');
    assert.match(reason, re, 'the deny names its rule for ' + JSON.stringify(command));
  }
});

test('F6.10 a plain push, pull-request commands other than merge, help, a local merge and text that only mentions the words are allowed', () => {
  const dir = makeProject({ stage: 'building' });
  for (const command of ALLOWED) {
    const r = runBash(dir, command);
    assert.strictEqual(r.status, 0, JSON.stringify(command) + ': exit 0, stderr ' + JSON.stringify(r.stderr));
    assert.strictEqual(r.stdout.trim(), '', 'not allowed: ' + JSON.stringify(command) + ' → ' + r.stdout);
  }
  assert.deepStrictEqual(readJournal(dir).filter((l) => l.event === 'block' || l.event === 'error'), [], 'nothing journaled');
});

test('F6.10 each denied merge / force push appends one journal block line with the stage and the reason', () => {
  const dir = makeProject({ stage: 'building' });
  const merge = denyReason(runBash(dir, 'gh pr merge 12 --squash'));
  runBash(dir, 'git push -u origin ticket/1-x'); // allowed: no line
  const force = denyReason(runBash(dir, 'git push --force'));
  assert.match(String(merge), MERGE_RE);
  assert.match(String(force), FORCE_RE);
  const lines = readJournal(dir).filter((l) => l.event === 'block');
  assert.deepStrictEqual(lines.map((l) => [l.stage, l.reason]), [['building', merge], ['building', force]]);
  for (const l of lines) assert.match(l.ts, TS_RE);
});

test('F6.10 outside a factory project nothing is checked', () => {
  const dir = makeProject({ stage: null, blueprint: false }); // no specs/README.md
  for (const command of ['gh pr merge 12', 'git push --force', 'gh api -X PUT repos/o/r/pulls/12/merge']) {
    const r = runBash(dir, command);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout.trim(), '', 'allowed outside a project: ' + command);
  }
  assert.deepStrictEqual(readJournal(dir), []);
});

test('F6.10 the Deploy command is still denied without the deploy gate, next to the merge / force-push rule', () => {
  const agents = ['# AGENTS.md', '', '## Stack & commands', '', '- Deploy: `sh deploy.sh`', ''].join('\n');
  const dir = makeProject({ stage: 'verified', files: { 'AGENTS.md': agents } });
  assert.match(String(denyReason(runBash(dir, 'sh deploy.sh'))), /deploy blocked: .*gate deploy/);
  assert.match(String(denyReason(runBash(dir, 'gh pr merge 12 && sh deploy.sh'))), MERGE_RE);
});

test('F6.10 a guard failure on the Bash entry lets the call through with a warning and one journal error line', () => {
  const dir = makeProject({ stage: 'building' });
  const inputs = [null, 7, 'gh pr merge 12', ['gh pr merge 12']]; // `tool_input` is not an object: the rule cannot read it
  inputs.forEach((toolInput, i) => {
    const at = 'tool_input ' + JSON.stringify(toolInput);
    const r = runHook('bash', loadEvent('pre_tool_use_bash', { cwd: dir, tool_input: toolInput }));
    assert.strictEqual(r.status, 0, at + ': ' + r.stderr);
    assert.strictEqual(denyReason(r), null, at + ': never a deny');
    assert.deepStrictEqual(Object.keys(r.json || {}), ['systemMessage'], at + ': ' + JSON.stringify(r.stdout));
    assert.match(r.json.systemMessage, /^factory guard error: .*tool_input is not an object — this Bash call was not checked$/, at);
    const errors = readJournal(dir).filter((l) => l.event === 'error');
    assert.strictEqual(errors.length, i + 1, at + ': one journal error line');
    assert.deepStrictEqual([errors[i].stage, errors[i].reason + ' — this Bash call was not checked'], ['building', r.json.systemMessage]);
    assert.match(errors[i].ts, TS_RE);
  });
  assert.deepStrictEqual(readJournal(dir).filter((l) => l.event === 'block'), [], 'a failure is never journaled as a block');
});

// --- Property (F6.10): generated commands built from the denied / the allowed forms ---

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('F6.10 property any command built from the denied forms is denied, any built from the allowed forms is allowed', () => {
  const SEED = 20261204;
  const RUNS = 120;
  const rnd = mulberry32(SEED);
  const int = (n) => Math.floor(rnd() * n);
  const pick = (list) => list[int(list.length)];
  const some = (list) => list.filter(() => rnd() < 0.4);
  const shuffle = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const gap = () => pick([' ', ' ', '  ', '   ', ' \\\n  ']); // one space, extra spaces, a continued line
  const join = (words) => words.reduce((s, w) => (s ? s + gap() + w : w), '');

  const PR = ['12', '', 'https://github.com/o/r/pull/7', 'ticket/1-x'];
  const MERGE_FLAGS = ['--squash', '--merge', '--rebase', '--auto', '--admin', '--delete-branch', '-d', '-s', '--body "done"'];
  const REMOTE = [[], ['origin'], ['origin', 'main'], ['origin', 'ticket/1-x']];
  const FORCE = ['--force', '-f', '-uf', '-fu', '--force-with-lease', '--force-with-lease=main', '--force-if-includes'];
  const PUSH_FLAGS = ['-u', '--tags', '--follow-tags', '--no-verify', '-q'];
  const GIT_GLOBAL = [[], [], ['-C', 'sub'], ['-c', 'push.default=current']];

  /** [words of a command that must be denied, its rule] */
  const denied = () => {
    const kind = int(4);
    if (kind === 0) {
      const tail = shuffle([pick(PR), ...some(MERGE_FLAGS)].filter(Boolean));
      return [['gh', 'pr', 'merge', ...tail], MERGE_RE];
    }
    if (kind === 1) {
      const url = pick(['repos/o/r/pulls/12/merge', '/repos/o/r/pulls/7/merge', '"repos/{owner}/{repo}/pulls/3/merge"']);
      return [['gh', 'api', ...shuffle([url, pick(['-X PUT', '--method PUT', '-XPUT']), ...some(['-f merge_method=squash', '--silent'])])], MERGE_RE];
    }
    if (kind === 2) {
      return [['git', ...pick(GIT_GLOBAL), 'push', ...shuffle([...pick(REMOTE), pick(FORCE), ...some(PUSH_FLAGS)])], FORCE_RE];
    }
    const ref = pick(['+main', '+HEAD:main', '+ticket/1-x', '"+refs/heads/x:refs/heads/x"']);
    return [['git', ...pick(GIT_GLOBAL), 'push', ...some(PUSH_FLAGS), 'origin', ref], FORCE_RE];
  };
  const allowed = () => pick([
    () => ['git', ...pick(GIT_GLOBAL), 'push', ...shuffle([...pick(REMOTE), ...some(PUSH_FLAGS)])],
    () => ['gh', 'pr', pick(['create', 'view', 'list', 'checks', 'status', 'diff']), ...some(['12', '--web', '--json state'])],
    () => ['gh', 'pr', 'merge', '--help'],
    () => ['git', 'merge', ...some(['--no-ff', '--squash']), pick(['feature', 'ticket/1-x', 'main'])],
    () => ['echo', pick(['"gh pr merge 12"', '\'git push --force\'', '"git push -f origin +main"'])],
    () => ['grep', '-rn', pick(['\'git push --force\'', '"gh pr merge"', '\'pulls/12/merge\'']), '.'],
    () => ['git', 'commit', '-m', pick(['"never gh pr merge"', '"no git push --force here"'])],
    () => ['gh', 'api', pick(['repos/o/r/pulls/12', 'repos/o/r/pulls/12/commits', 'repos/o/r/merges'])],
  ])();
  // neutral context around the command: none of it merges or force-pushes
  const BEFORE = ['', '', 'git status && ', 'cd . ; ', 'echo y | ', 'env X=1 ', 'A=1 B=2 ', 'git fetch origin\n', 'true || ',
    'echo "gh pr merge" && ', 'git add -A && git commit -m "x" && '];
  const AFTER = ['', '', ' && echo ok', ' ; git status', ' | cat', ' 2>&1 | tail -n 5', '\necho done', ' || true'];
  const wrap = (cmd) => pick([(c) => c, (c) => c, (c) => '(' + c + ')', (c) => '( ' + c + ' )', (c) => 'x=$(' + c + ')'])(cmd);

  const dir = makeProject({ stage: 'building' });
  for (let run = 0; run < RUNS; run++) {
    const mustDeny = run % 2 === 0;
    const [words, re] = mustDeny ? denied() : [allowed(), null];
    const command = pick(BEFORE) + wrap(join(words)) + pick(AFTER);
    const at = 'seed ' + SEED + ' run ' + run + ' command ' + JSON.stringify(command);
    const r = runBash(dir, command);
    assert.strictEqual(r.status, 0, at + ': exit 0, stderr ' + JSON.stringify(r.stderr));
    if (mustDeny) {
      const reason = denyReason(r);
      assert.ok(reason !== null, 'not denied — ' + at + ' → stdout ' + JSON.stringify(r.stdout));
      assert.match(reason, re, 'wrong rule — ' + at);
    } else {
      assert.strictEqual(r.stdout.trim(), '', 'not allowed — ' + at + ' → ' + r.stdout);
    }
  }
});

// --- Local tickets: `factory.mjs ticket next | take <id> | set <id> <status>` (F6.9, F6.12, F6.13) ---

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { runFactory } = require('./helpers.cjs');

const TICKETS = 'specs/tickets.md';
const TICKETS_TEXT = [
  '# Tickets', '',
  '- [x] #1 Login page',
  '- [~] #2 Password reset',
  '- [?] #3 Profile photo',
  '- [ ] #4 Export to CSV, with headers!',
  '- [ ] #5 Dark mode',
  '', 'Notes: free text is kept.', '',
].join('\n');
const STATUS_NAMES = /Todo, In progress, In review, Done/;

/** A git project with specs/tickets.md committed (clean tree). */
const ticketProject = (text = TICKETS_TEXT) => makeProject({ stage: 'building', files: { [TICKETS]: text }, git: true });
const ticket = (dir, ...args) => runFactory(['ticket', ...args], { cwd: dir });
const tickets = (dir) => fs.readFileSync(path.join(dir, TICKETS), 'utf8');

test('F6.12 ticket next takes the first Todo line of specs/tickets.md and names its branch', () => {
  const dir = ticketProject();
  const r = ticket(dir, 'next');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, 'ticket #4: Export to CSV, with headers!\nbranch: ticket/4-export-to-csv-with-headers\n');
  assert.strictEqual(tickets(dir), TICKETS_TEXT, 'next changes nothing');
  const none = ticketProject('- [x] #1 Done\n- [~] #2 Busy\n');
  const n = ticket(none, 'next');
  assert.strictEqual(n.status, 1);
  assert.match(n.stderr, /^\S+:\d+: ticket error: no Todo ticket in specs\/tickets\.md — nothing started/);
});

test('F6.12 ticket set writes the four markers [ ] [~] [?] [x] on that ticket\'s line only', () => {
  const dir = ticketProject();
  const steps = [['4', 'progress', '~'], ['#4', 'review', '?'], ['4', 'done', 'x'], ['4', 'todo', ' ']];
  for (const [id, status, mark] of steps) {
    const r = ticket(dir, 'set', id, status);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(tickets(dir), TICKETS_TEXT.replace('- [ ] #4 ', `- [${mark}] #4 `), `${status} → [${mark}]`);
  }
  // In progress / In review / Done are read back from the markers
  assert.match(ticket(dir, 'take', '2').stderr, /#2 is In progress, not Todo/);
  assert.match(ticket(dir, 'take', '3').stderr, /#3 is In review, not Todo/);
  assert.match(ticket(dir, 'take', '1').stderr, /#1 is Done, not Todo/);
});

test('F6.9 take: an unknown id, a ticket that is not Todo or uncommitted changes start nothing and name the reason', () => {
  const dir = ticketProject();
  const head = spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout;
  const cases = [
    [['take', '99'], /^\S+:\d+: ticket error: #99 is not in specs\/tickets\.md — nothing started/],
    [['take', '2'], /^\S+:\d+: ticket error: #2 is In progress, not Todo — nothing started/],
    [['set', '99', 'done'], /^\S+:\d+: ticket error: #99 is not in specs\/tickets\.md — nothing changed/],
    [['take'], /^\S+:\d+: ticket error: usage: /],
  ];
  for (const [args, reason] of cases) {
    const r = ticket(dir, ...args);
    assert.deepStrictEqual([r.status, r.stdout], [1, ''], args.join(' '));
    assert.match(r.stderr, reason, args.join(' '));
    assert.strictEqual(tickets(dir), TICKETS_TEXT, args.join(' ') + ': tickets.md unchanged');
  }
  const ok = ticket(dir, 'take', '5');
  assert.strictEqual(ok.stdout, 'ticket #5: Dark mode\nbranch: ticket/5-dark-mode\n', ok.stderr);
  // uncommitted changes — a modified tracked file or a new file — block take and next
  for (const change of [() => fs.appendFileSync(path.join(dir, 'specs/README.md'), '\nmine\n'),
    () => fs.writeFileSync(path.join(dir, 'new.txt'), 'x\n')]) {
    change();
    for (const args of [['take', '5'], ['next']]) {
      const r = ticket(dir, ...args);
      assert.deepStrictEqual([r.status, r.stdout], [1, ''], args.join(' '));
      assert.match(r.stderr, /^\S+:\d+: ticket error: the working tree has uncommitted changes .*— nothing started/, args.join(' '));
    }
    spawnSync('git', ['-C', dir, 'checkout', '-q', '--', '.']);
    fs.rmSync(path.join(dir, 'new.txt'), { force: true });
  }
  // a journal line the hook appended is not the user's change: it never blocks a ticket
  fs.appendFileSync(path.join(dir, 'specs/journal.jsonl'), '{"event":"block"}\n');
  assert.strictEqual(ticket(dir, 'take', '5').status, 0, 'journal-only change: take starts');
  assert.strictEqual(spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout, head, 'no commit, no branch');
  // no tickets file / not a git repo
  const bare = makeProject({ stage: 'building', git: true });
  assert.match(ticket(bare, 'next').stderr, /^\S+:\d+: ticket error: no specs\/tickets\.md/);
  const noGit = makeProject({ stage: 'building', files: { [TICKETS]: TICKETS_TEXT } });
  const g = ticket(noGit, 'take', '4');
  assert.strictEqual(g.status, 1);
  assert.match(g.stderr, /^\S+:\d+: ticket error: .*not a git repository.*— nothing started/);
});

test('F6.13 a status outside the four changes nothing, names Todo, In progress, In review, Done and exits 1', () => {
  const dir = ticketProject();
  for (const status of ['closed', 'Done!', '', 'x', 'in-review']) {
    const r = ticket(dir, 'set', '4', status);
    assert.deepStrictEqual([r.status, r.stdout], [1, ''], JSON.stringify(status));
    assert.match(r.stderr, /^\S+:\d+: ticket error: status /, JSON.stringify(status));
    assert.match(r.stderr, STATUS_NAMES, JSON.stringify(status));
    assert.match(r.stderr, /nothing changed/);
    assert.strictEqual(tickets(dir), TICKETS_TEXT);
  }
});

test('F6.12 property: set changes only the marker of its ticket line, CRLF and other lines byte-identical (100 files)', () => {
  let seed = 37;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const int = (n) => Math.floor(rand() * n);
  const MARKS = { todo: ' ', progress: '~', review: '?', done: 'x' };
  const dir = ticketProject('');
  for (let n = 0; n < 100; n++) {
    const eol = rand() < 0.3 ? '\r\n' : '\n';
    const lines = [];
    const ids = [];
    for (let i = 0; i < 1 + int(8); i++) {
      if (rand() < 0.2) lines.push(['', '## Later', 'some text #7 here', '- [ ] not a ticket'][int(4)]);
      const id = String(10 + n * 10 + i);
      ids.push([id, lines.length]);
      lines.push(`- [${' ~?x'[int(4)]}] #${id} Title ${'ab ,.-'.repeat(int(3))}${id}`);
    }
    const text = lines.join(eol) + (rand() < 0.5 ? eol : '');
    fs.writeFileSync(path.join(dir, TICKETS), text);
    const [id, at] = ids[int(ids.length)];
    const status = Object.keys(MARKS)[int(4)];
    const r = ticket(dir, 'set', id, status);
    const expected = lines.map((l, i) => (i === at ? l.replace(/^- \[.\]/, `- [${MARKS[status]}]`) : l)).join(eol)
      + (text.endsWith(eol) ? eol : '');
    const input = `failing input #${n}: set ${id} ${status} in ${JSON.stringify(text)}`;
    assert.strictEqual(r.status, 0, input + '\n' + r.stderr);
    assert.strictEqual(tickets(dir), expected, input);
  }
});

test('F6.12 set that cannot write specs/tickets.md changes nothing, leaves no temp file, names the error, exits 1', (t) => {
  const dir = ticketProject();
  const specs = path.join(dir, 'specs');
  fs.chmodSync(specs, 0o555);
  t.after(() => fs.chmodSync(specs, 0o755));
  const r = ticket(dir, 'set', '4', 'done');
  fs.chmodSync(specs, 0o755);
  assert.deepStrictEqual([r.status, r.stdout], [1, '']);
  assert.match(r.stderr, /^\S+:\d+: ticket error: cannot write .*specs\/tickets\.md: .*— nothing changed\n$/);
  assert.ok(!/\n\s+at /.test(r.stderr), 'no stack trace');
  assert.strictEqual(tickets(dir), TICKETS_TEXT);
  assert.ok(!fs.existsSync(path.join(specs, 'tickets.md.tmp')));
});

// --- The ticket skill and the blueprint stage `ticket` (F6.2–F6.8). There is no program for most of F6: the
// "system" is .claude/skills/ticket/SKILL.md; its bash blocks run in temp projects with `gh` faked on PATH. ---

const { REPO, HOOKS_DIR, tempDir } = require('./helpers.cjs');

const readRepo = (rel) => fs.readFileSync(repoPath(rel), 'utf8');
const ticketSkill = () => readRepo('.claude/skills/ticket/SKILL.md');
/** Lower case, emphasis / code marks removed, whitespace runs → one space. */
const norm = (s) => s.toLowerCase().replace(/[`*]/g, '').replace(/\s+/g, ' ');

/** Raw text of the ticket skill's `## <name>` section (heading starts with it), up to the next `## `. */
function skillSection(name) {
  const lines = ticketSkill().split('\n');
  const start = lines.findIndex((l) => l.startsWith('## ') && l.slice(3).startsWith(name));
  assert.ok(start !== -1, 'the ticket skill has a `## ' + name + '` section');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
}

/** The one ```bash block of a section that holds every string of `has`. */
function block(section, ...has) {
  const found = [...skillSection(section).matchAll(/```bash\n([\s\S]*?)```/g)].map((m) => m[1]).filter((b) => has.every((s) => b.includes(s)));
  assert.strictEqual(found.length, 1, `\`## ${section}\`: one bash block with ${has.join(', ')}, got ${found.length}`);
  return found[0];
}

/** A bin folder whose `gh` prints `stdout` and exits `status`; its calls are logged to gh.log. */
function fakeGh({ stdout = '', status = 0 } = {}) {
  const bin = tempDir();
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho "$*" >> "${bin}/gh.log"\nprintf '%s' '${stdout.replace(/'/g, "'\\''")}'\nexit ${status}\n`, { mode: 0o755 });
  return { bin, log: () => (fs.existsSync(path.join(bin, 'gh.log')) ? fs.readFileSync(path.join(bin, 'gh.log'), 'utf8') : '') };
}

/** Run a skill block in the project: `<id>`, `<branch>`, `<default>` substituted, `gh` from `bin` first on PATH;
 * the `factory` command runs the runtime under test (HOOKS_DIR). */
function runBlock(script, dir, { bin, vars = {} } = {}) {
  const runtime = 'node ' + JSON.stringify(path.join(HOOKS_DIR, 'factory.mjs')) + ' ';
  let s = script.replace(/(^|[\s;&|(`])factory (?=[a-z])/g, (m, pre) => pre + runtime);
  for (const [k, v] of Object.entries(vars)) s = s.split(`<${k}>`).join(v);
  const PATH = [bin, path.dirname(process.execPath), process.env.PATH].filter(Boolean).join(path.delimiter);
  const gitEnv = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.invalid', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'false' };
  return spawnSync('sh', ['-c', s], { cwd: dir, env: { ...process.env, ...gitEnv, PATH }, encoding: 'utf8' });
}

const gitOut = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).stdout.trim();

test('F6.4 the blueprint has a guarded stage `ticket` with its entry; check passes; the skill runs the blueprint\'s stages without a question per stage', () => {
  const bp = JSON.parse(readRepo('blueprint.json'));
  const stage = bp.stages.ticket;
  assert.ok(stage, 'stage `ticket`');
  assert.strictEqual(stage.skill, 'ticket');
  assert.strictEqual(stage.guarded, true);
  assert.ok(Array.isArray(stage.to) && stage.to.length >= 2, 'the stages a ticket goes to');
  for (const t of stage.to) {
    assert.ok(bp.stages[t.stage], 'known stage ' + t.stage);
    assert.ok(['machine', 'judgement'].includes(t.check) && t.when, JSON.stringify(t));
  }
  assert.ok(bp.entries.some((e) => e.stage === 'ticket' && /^\/ticket\b/.test(e.command)), 'entry /ticket');
  assert.strictEqual(runFactory(['check']).status, 0);
  // the guard: /ticket starts in a project; a broken blueprint blocks it like every stage command (F1.6)
  const ok = makeProject({ stage: 'building' });
  assert.strictEqual(runHook('guard', loadEvent('user_prompt_expansion', { cwd: ok, command_name: 'ticket', prompt: '/ticket' })).stdout, '');
  const broken = makeProject({ stage: 'building', blueprint: '{"stages": {' });
  const r = runHook('guard', loadEvent('user_prompt_expansion', { cwd: broken, command_name: 'ticket', prompt: '/ticket 4' }));
  assert.match(r.json && r.json.reason, /^ticket blocked: blueprint error: /);
  // the skill names the blueprint as the flow, asks no question per stage, stops at a hard gate or an open decision
  const run = norm(skillSection('3. Run the stages'));
  assert.ok(run.includes('blueprint.json → stages.ticket.to'), 'the first stage comes from the blueprint');
  assert.ok(run.includes('no question per stage'));
  assert.match(run, /stop at the first hard gate or open decision/);
});

test('F6.2 /ticket <id> takes that ticket, /ticket without an id the first Todo one — through `factory ticket`', () => {
  const take = skillSection('1. Take');
  assert.ok(take.includes('factory ticket take <id>'), 'with an id');
  assert.ok(take.includes('factory ticket next'), 'without an id');
  assert.match(norm(take), /exit 1 → show its reason and stop/);
});

test('F6.3 taking a ticket creates ticket/<id>-<slug> from the default branch and sets the ticket In progress', () => {
  const dir = makeProject({ stage: 'building', files: { [TICKETS]: TICKETS_TEXT }, git: true });
  const base = gitOut(dir, 'rev-parse', '--abbrev-ref', 'HEAD');
  spawnSync('git', ['-C', dir, 'switch', '-q', '-c', 'elsewhere']);
  fs.writeFileSync(path.join(dir, 'other.txt'), 'x\n');
  spawnSync('git', ['-C', dir, 'add', '-A']);
  spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'other']);
  const taken = ticket(dir, 'take', '5');
  const branch = taken.stdout.match(/^branch: (.*)$/m)[1];
  const r = runBlock(block('2. Branch', 'git switch'), dir, { vars: { id: '5', branch, default: base } });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(gitOut(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), 'ticket/5-dark-mode');
  assert.strictEqual(gitOut(dir, 'rev-parse', 'HEAD~1'), gitOut(dir, 'rev-parse', base), 'branched from the default branch (+ the status commit)');
  assert.ok(tickets(dir).includes('- [~] #5 Dark mode'), 'In progress');
  assert.strictEqual(gitOut(dir, 'status', '--porcelain'), '', 'the status change is committed');
  assert.strictEqual(gitOut(dir, 'log', '-1', '--format=%s'), 'ticket #5: In progress');
});

test('F6.5 verify PASS: commit, push, a pull request naming the ticket, EARS ids and verdict, ticket In review', () => {
  const pr = skillSection('4. Pull request');
  const n = norm(pr);
  assert.match(n, /verify pass with nothing to fix/);
  assert.ok(pr.includes('git push -u origin <branch>'));
  assert.ok(pr.includes('gh pr create --base <default> --head <branch>'), pr);
  for (const part of ['#<id>', 'ears ids', 'verdict']) assert.ok(n.includes(part), 'the body names ' + part);
  assert.ok(pr.includes('factory ticket set <id> review'));
  assert.ok(pr.indexOf('git commit') < pr.indexOf('git push') && pr.indexOf('git push') < pr.indexOf('gh pr create'));
});

test('F6.6 a merged pull request sets its ticket Done at the next /ticket or /board run', () => {
  const dir = ticketProject();
  const gh = fakeGh({ stdout: 'ticket/3-profile-photo\nticket/30-other\nmain\nticket/2-password-reset\n' });
  const r = runBlock(block('Done after merge', 'gh pr list'), dir, { bin: gh.bin });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(gh.log(), /pr list --state merged/);
  // #3 was In review and its branch is merged → Done; #2 is In progress, not In review → unchanged
  assert.strictEqual(tickets(dir), TICKETS_TEXT.replace('- [?] #3 ', '- [x] #3 '));
  assert.strictEqual(gitOut(dir, 'status', '--porcelain'), '', 'Done is committed');
  assert.strictEqual(gitOut(dir, 'log', '-1', '--format=%s'), 'ticket #3: Done');
  // gh failing (not logged in) changes nothing and does not fail the run
  const failing = fakeGh({ status: 1 });
  const again = ticketProject();
  assert.strictEqual(runBlock(block('Done after merge', 'gh pr list'), again, { bin: failing.bin }).status, 0);
  assert.strictEqual(tickets(again), TICKETS_TEXT);
  // both runs do it: the ticket skill first, /board names that section
  assert.match(norm(skillSection('0.')), /done after merge/);
  assert.ok(readRepo('.claude/skills/board/SKILL.md').includes('${CLAUDE_PLUGIN_ROOT}/skills/ticket/SKILL.md → ## Done after merge'));
});

test('F6.7 gh not logged in when a push or pull request is due → stop, keep the branch, tell the user to run gh auth login', () => {
  const n = norm(skillSection('4. Pull request'));
  assert.ok(n.includes('gh auth status'), 'checked before the push');
  assert.match(n, /fails → stop[^.]*keep the branch[^.]*gh auth login/);
  assert.ok(n.indexOf('gh auth status') < n.indexOf('git push'));
});

test('F6.8 provider gitlab → the branch stays local, merge requests are not supported yet', () => {
  const n = norm(skillSection('4. Pull request'));
  assert.match(n, /provider: gitlab → [^.]*branch (stays|is kept) local[^.]*merge requests are not supported yet/);
});

// --- F6.1 provider and ticket-source question, F6.11 branch + pull request rule, F6 e2e ---

/** Raw text of a markdown file's `## <heading>` section, up to the next `## `. */
function mdSection(text, heading) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.trim() === '## ' + heading || l.startsWith('## ' + heading + ' '));
  assert.ok(start !== -1, '`## ' + heading + '`');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
}

test('F6.1 factory-start asks the git provider and the ticket source and records both in AGENTS.md', () => {
  for (const rel of ['skills/factory-start/SKILL.md', 'specs/templates/factory-start/SKILL.md']) { // plugin · v2
  const start = readRepo(rel);
  const at = start.indexOf('### Provider and tickets');
  assert.ok(at >= 0, rel + ' has `### Provider and tickets`');
  const end = start.indexOf('\n## ', at);
  const part = norm(start.slice(at, end < 0 ? undefined : end));
  assert.match(part, /askuserquestion/);
  assert.match(part, /provider[^|]*github \(recommended\) \/ gitlab/);
  assert.match(part, /tickets[^|]*specs\/tickets\.md \(recommended\) \/ a github projects board/);
  assert.ok(part.includes('provider: <github | gitlab>') && part.includes('tickets: <local | github <owner> <number>>'),
    'both answers recorded as AGENTS.md lines');
  assert.match(part, /both modes/, 'asked in the new-folder and the init / existing-folder mode');
  }
  // the template AGENTS.md carries the two keys in Stack & commands
  const stack = mdSection(readRepo('AGENTS.md'), 'Stack & commands');
  assert.match(stack, /^- Provider: (github|gitlab)$/m);
  assert.match(stack, /^- Tickets: (local|github \S+ \d+)$/m);
});

test('F6.11 AGENTS.md states that every task starts on a new branch and ends with a pull request', () => {
  const rules = norm(mdSection(readRepo('AGENTS.md'), 'Rules'));
  assert.ok(rules.includes('every task starts on a new branch and ends with a pull request'), rules.slice(0, 200));
  assert.ok(rules.includes('never merge'), 'merging stays the user\'s call (F6.10)');
});

test('F6 e2e a local ticket: next, branch, push, pull request, In review; merged → Done; gh pr merge denied', () => {
  const dir = ticketProject();
  const origin = tempDir();
  spawnSync('git', ['init', '-q', '--bare', origin]);
  const base = gitOut(dir, 'rev-parse', '--abbrev-ref', 'HEAD');
  spawnSync('git', ['-C', dir, 'remote', 'add', 'origin', origin]);
  assert.strictEqual(spawnSync('git', ['-C', dir, 'push', '-q', 'origin', base]).status, 0);

  // step 1: the first Todo ticket
  const next = runBlock('factory ticket next', dir);
  assert.strictEqual(next.status, 0, next.stderr);
  const [, id, title] = next.stdout.match(/^ticket #(\S+): (.*)$/m);
  const branch = next.stdout.match(/^branch: (.*)$/m)[1];
  assert.deepStrictEqual([id, branch], ['4', 'ticket/4-export-to-csv-with-headers']);
  // step 2: branch from the default branch, In progress
  const sw = runBlock(block('2. Branch', 'git switch'), dir, { vars: { id, branch, default: base } });
  assert.strictEqual(sw.status, 0, sw.stderr);
  assert.ok(tickets(dir).includes('- [~] #4 '));
  // step 3 is the stages' own work — here one file
  fs.writeFileSync(path.join(dir, 'export.js'), 'module.exports = () => "csv";\n');
  // step 4: commit, push, pull request (gh faked), In review
  const gh = fakeGh({ stdout: 'https://github.example/pr/1' });
  const body = path.join(tempDir(), 'body.md');
  fs.writeFileSync(body, `Ticket #${id} — ${title}\nEARS ids: F6.12\nVerify: PASS · round 1\n`);
  const pr = runBlock(block('4. Pull request', 'gh pr create'), dir,
    { bin: gh.bin, vars: { id, branch, default: base, title, 'body file': body } });
  assert.strictEqual(pr.status, 0, pr.stdout + pr.stderr);
  assert.strictEqual(gitOut(origin, 'rev-parse', branch), gitOut(dir, 'rev-parse', 'HEAD'), 'the branch is pushed');
  assert.ok(gitOut(dir, 'show', '--stat', 'HEAD~1').includes('export.js'), 'the work is committed (then the In review commit)');
  assert.ok(gh.log().includes(`pr create --base ${base} --head ${branch}`), gh.log());
  assert.ok(tickets(dir).includes('- [?] #4 '), 'In review');
  assert.strictEqual(gitOut(dir, 'status', '--porcelain'), '', 'In review is committed and pushed with the branch');
  assert.ok(gitOut(origin, 'show', `${branch}:specs/tickets.md`).includes('- [?] #4 '), 'the pushed branch says In review');
  // the agent never merges: the Bash guard denies it in this project
  assert.match(denyReason(runBash(dir, 'gh pr merge 1 --squash')) || '', MERGE_RE);
  // the user merged it: the next /ticket or /board run sets Done
  const merged = fakeGh({ stdout: branch + '\n' });
  assert.strictEqual(runBlock(block('Done after merge', 'gh pr list'), dir, { bin: merged.bin }).status, 0);
  assert.ok(tickets(dir).includes('- [x] #4 '), 'Done');
  assert.strictEqual(runBlock('factory ticket next', dir).stdout.split('\n')[0], 'ticket #5: Dark mode');
});

test('F6.14 a tickets.md with a BOM or invalid UTF-8: next, take and set change nothing, name the file and the error, exit 1', () => {
  const cases = [
    ['a BOM', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(TICKETS_TEXT)]), /BOM/],
    ['invalid UTF-8', Buffer.concat(TICKETS_TEXT.split('Profile photo').flatMap((part, i) => (i ? [Buffer.from([0xff, 0xfe]), Buffer.from(part)]
      : [Buffer.from(part)]))), /invalid UTF-8/],
  ];
  for (const [what, bytes, error] of cases) {
    const dir = makeProject({ stage: 'building', git: true });
    fs.writeFileSync(path.join(dir, TICKETS), bytes);
    spawnSync('git', ['-C', dir, 'add', '-A']);
    spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'tickets']);
    for (const args of [['next'], ['take', '4'], ['set', '3', 'progress'], ['set', '7', 'done']]) {
      const r = ticket(dir, ...args);
      const label = `${what}: ticket ${args.join(' ')}`;
      assert.deepStrictEqual([r.status, r.stdout], [1, ''], label + ': ' + r.stderr);
      assert.ok(r.stderr.replace(/^\S+:\d+: /, "").startsWith('ticket error: ' + path.join(dir, TICKETS) + ': '), label + ': ' + r.stderr);
      assert.match(r.stderr, error, label);
      assert.match(r.stderr, /— nothing (started|changed)\n$/, label);
      assert.deepStrictEqual(fs.readFileSync(path.join(dir, TICKETS)), bytes, label + ': file unchanged');
    }
  }
});

test('F6.15 ticket list prints every ticket grouped by status in board order, and changes nothing', () => {
  const dir = makeProject({ stage: 'building', files: { [TICKETS]: TICKETS_TEXT } });
  const r = ticket(dir, 'list');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, ['Todo (2)', '  #4 Export to CSV, with headers!', '  #5 Dark mode', 'In progress (1)',
    '  #2 Password reset', 'In review (1)', '  #3 Profile photo', 'Done (1)', '  #1 Login page', ''].join('\n'));
  assert.strictEqual(tickets(dir), TICKETS_TEXT);
  const empty = ticket(makeProject({ stage: 'building' }), 'list');
  assert.strictEqual(empty.status, 1);
  assert.match(empty.stderr, /no specs\/tickets\.md/);
});
