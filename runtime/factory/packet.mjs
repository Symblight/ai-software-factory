// @ts-check
// `factory packet <build T<n> | review | verify>` (F10.3): the context packet a stage pastes into its subagent's prompt —
// EARS lines in scope, the named tech-overview sections, changed and uncommitted files, the last round's open issues,
// accepted minors. Reads only; a part with nothing in it prints `none`.
import { spawnSync } from 'node:child_process';
import { print, eprint } from './io.mjs';
import { findProject, read, section } from './project.mjs';

const PRODUCT = 'specs/PRODUCT.md';
const TASKS = 'specs/tasks.md';
const OVERVIEW = 'specs/tech-overview.md';
/** An id line of PRODUCT.md: `- F1.2 …` / `- E1 …`, with its indented continuation lines. */
const ID_LINE = /^- ((?:F\d+\.\d+)|(?:E\d+)) /;
/** Issue lines of a review / verify round: `1. [blocker] …`, `2. [major] …`, `- B1 …`. */
const ISSUE = /^(?:\d+\.|-)\s.*\[(?:blocker|major)\]/i;

/** @param {string} text @returns {Map<string, string[]>} id → its line and continuation lines */
function idLines(text) {
  const out = new Map();
  let current = null;
  for (const line of text.split('\n')) {
    const m = ID_LINE.exec(line);
    if (m) out.set(current = m[1], [line]);
    else if (current !== null && /^\s+\S/.test(line)) out.get(current).push(line);
    else current = null;
  }
  return out;
}

/** @param {string} text @returns {string[]} the lines of the last `## Round` (to the next `## ` or the end) */
function lastRound(text) {
  const lines = text.split('\n');
  const at = lines.map((l, i) => (l.startsWith('## Round') ? i : -1)).filter((i) => i >= 0).pop();
  if (at === undefined) return [];
  const end = lines.findIndex((l, i) => i > at && l.startsWith('## '));
  return lines.slice(at, end < 0 ? undefined : end);
}

/** @param {string[]} round @param {string} heading @returns {string[]} the lines under `### <heading>` in a round */
function sub(round, heading) {
  const at = round.findIndex((l) => l.trim() === '### ' + heading);
  if (at < 0) return [];
  const end = round.findIndex((l, i) => i > at && /^#{2,3} /.test(l));
  return round.slice(at + 1, end < 0 ? undefined : end).filter((l) => l.trim());
}

/** @param {string} root @returns {string[]} changed and uncommitted files outside specs/ (`git status`); no git → `no git` */
function changedFiles(root) {
  const r = spawnSync('git', ['-C', root, 'status', '--porcelain=v1', '-z', '-uall', '--', '.', ':!specs'], { encoding: 'utf8' });
  if (r.status !== 0) return ['no git'];
  // -z: `XY path\0`; a rename or copy is `XY new\0old\0` — the new path counts, the old one is skipped
  const out = [];
  const items = r.stdout.split('\0');
  for (let i = 0; i < items.length; i++) {
    if (!items[i]) continue;
    out.push(items[i].slice(3));
    if (/^[RC]/.test(items[i])) i++;
  }
  return out;
}

/** @param {string} title @param {string[]} lines */
const part = (title, lines) => print(`## ${title}\n${lines.length ? lines.join('\n') : 'none'}\n`);

/** `factory packet <build T<n> | review | verify>`. @param {string[]} args @returns {number} exit code */
export function cmdPacket(args) {
  const [kind, task] = args;
  if (!['build', 'review', 'verify'].includes(kind) || (kind === 'build' ? !/^T\d+$/.test(task || '') || args.length !== 2
    : args.length !== 1)) {
    eprint('usage: factory packet <build T<n> | review | verify>');
    return 1;
  }
  const root = findProject(process.cwd());
  if (root === null) {
    eprint('packet error: no specs/README.md at or above ' + process.cwd());
    return 1;
  }
  const product = read(root, PRODUCT);
  if (product === null) {
    eprint(`packet error: ${PRODUCT}: missing — nothing to put in the packet`);
    return 1;
  }
  const ids = idLines(product);
  if (kind === 'build') {
    const tasks = (read(root, TASKS) || '').split('\n');
    const at = tasks.findIndex((l) => new RegExp(`^- \\[.\\] ${task} `).test(l));
    if (at < 0) {
      eprint(`packet error: ${TASKS}: no task ${task}`);
      return 1;
    }
    let end = at + 1;
    while (end < tasks.length && /^\s+\S/.test(tasks[end])) end++;
    const taskLines = tasks.slice(at, end);
    const scope = [...new Set((taskLines[0].match(/\b(?:F\d+\.\d+|E\d+)\b/g) || []))];
    const features = [...new Set(scope.map((id) => id.split('.')[0]))];
    const components = section(read(root, OVERVIEW) || '', 'Components')
      .filter((l) => l.startsWith('|') && features.some((f) => new RegExp(`\\b${f}(?:[.,\\s|–-]|$)`).test(l)));
    part('Task', taskLines);
    part('EARS', scope.flatMap((id) => ids.get(id) || [`${id}: not in ${PRODUCT}`]));
    part('tech-overview → Components', components);
    part('Changed files', changedFiles(root));
    return 0;
  }
  part('EARS', [...ids.values()].flat());
  if (kind === 'review') {
    const round = lastRound(read(root, 'specs/tech-review.md') || '');
    part('AGENTS.md → Stack & commands', section(read(root, 'AGENTS.md') || '', 'Stack & commands').filter((l) => l.trim()));
    part('Open issues (last round)', round.filter((l) => ISSUE.test(l)));
    part('Fixes applied (last round)', sub(round, 'Fixes applied'));
    part('Accepted minors', sub(round, 'Minor decisions').filter((l) => /→\s*accept/.test(l)));
    return 0;
  }
  const round = lastRound(read(root, 'specs/verify.md') || '');
  const files = spawnSync('git', ['-C', root, 'ls-files', '-co', '--exclude-standard', '--', '.', ':!specs'], { encoding: 'utf8' });
  part('Code files', files.status === 0 ? files.stdout.split('\n').filter(Boolean) : ['no git']);
  part('Changed files', changedFiles(root));
  part('Open issues (last round)', round.filter((l) => ISSUE.test(l)));
  part('Accepted minors', sub(round, 'Accepted by user'));
  return 0;
}
