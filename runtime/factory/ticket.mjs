// @ts-check
// `factory.mjs ticket list | next | take <id> | set <id> <status>`: local tickets in specs/tickets.md (F6.9, F6.12–F6.15).
// `next` / `take` only check and name the ticket and its branch; the `ticket` skill makes the branch and sets statuses.
import fs from 'node:fs';
import path from 'node:path';
import childProcess from 'node:child_process';
import { decodeStrict, print, eprint } from './io.mjs';
import { findProject } from './project.mjs';
import { JOURNAL } from './journal.mjs';

const TICKETS = 'specs/tickets.md';
/** `set` argument → [marker, name] (F6.12). */
const STATUSES = { todo: [' ', 'Todo'], progress: ['~', 'In progress'], review: ['?', 'In review'], done: ['x', 'Done'] };
const USAGE = 'usage: factory.mjs ticket list | next | take <id> | set <id> <todo | progress | review | done>';
/** `- [<marker>] #<id> <title>`, a trailing CR kept out of the title. */
const LINE_RE = /^- \[([ ~?x])\] #(\S+) (.*?)\r?$/;

/** @typedef {{ index: number, mark: string, id: string, title: string }} Ticket */

/** @param {string} text @returns {Ticket[]} the ticket lines, in file order */
function parse(text) {
  const out = [];
  text.split('\n').forEach((line, index) => {
    const m = LINE_RE.exec(line);
    if (m) out.push({ index, mark: m[1], id: m[2], title: m[3] });
  });
  return out;
}

/** @param {string} mark @returns {string} the status name of a marker */
const statusName = (mark) => Object.values(STATUSES).find(([m]) => m === mark)?.[1] ?? mark;

/** @param {string} title @returns {string} lower-case ASCII words joined by `-`, at most 40 characters */
function slug(title) {
  const words = title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return words.slice(0, 40).trim().replace(/ /g, '-');
}

/** @param {string} root @returns {string|null} why the tree is not clean (journal lines of the hook excluded); null = clean */
function dirtyTree(root) {
  const r = childProcess.spawnSync('git', ['status', '--porcelain', '--untracked-files=all', '--', '.', `:(exclude)${JOURNAL}`],
    { cwd: root, encoding: 'utf8' });
  if (r.error || r.status !== 0) return `${root} is not a git repository (git status failed)`;
  const files = r.stdout.split('\n').filter(Boolean).map((l) => l.slice(3));
  if (!files.length) return null;
  return `the working tree has uncommitted changes (${files.slice(0, 3).join(', ')}${files.length > 3 ? ', …' : ''}) — commit or stash first`;
}

/** @param {string[]} args @returns {number} exit code */
export function cmdTicket(args) {
  const [sub, id0, status] = args;
  const ok = ((sub === 'next' || sub === 'list') && args.length === 1) || (sub === 'take' && args.length === 2) || (sub === 'set' && args.length === 3);
  if (!ok) {
    eprint('ticket error: ' + USAGE);
    return 1;
  }
  const fail = (/** @type {string} */ why) => {
    eprint(`ticket error: ${why} — nothing ${sub === 'set' ? 'changed' : 'started'}`);
    return 1;
  };
  const root = findProject(process.cwd());
  if (root === null) return fail('not a factory project (no specs/README.md)');
  const file = path.join(root, TICKETS);
  let bytes;
  try {
    bytes = fs.readFileSync(file);
  } catch {
    return fail(`no ${TICKETS} in ${root}`);
  }
  let text;
  try {
    text = decodeStrict(bytes); // F6.14: invalid UTF-8 → JsonError('invalid UTF-8')
  } catch (e) {
    return fail(`${file}: ${e.message}`);
  }
  if (text.startsWith('\uFEFF')) return fail(`${file}: starts with a UTF-8 BOM`); // F6.14
  const all = parse(text);
  if (sub === 'list') { // F6.15: every ticket, grouped by status in board order
    for (const [mark, name] of Object.values(STATUSES)) {
      const group = all.filter((t) => t.mark === mark);
      print(`${name} (${group.length})`);
      for (const t of group) print(`  #${t.id} ${t.title}`);
    }
    return 0;
  }
  const id = sub === 'next' ? null : id0.replace(/^#/, '');
  if (sub === 'set' && !Object.prototype.hasOwnProperty.call(STATUSES, status)) {
    const names = Object.values(STATUSES).map(([, n]) => n).join(', ');
    return fail(`status ${JSON.stringify(status)} is not one of ${names} (${Object.keys(STATUSES).join(' | ')})`);
  }
  const found = id === null ? all.find((t) => t.mark === ' ') : all.find((t) => t.id === id);
  if (!found) return fail(id === null ? `no Todo ticket in ${TICKETS}` : `#${id} is not in ${TICKETS}`);

  if (sub === 'set') {
    const [mark, name] = STATUSES[/** @type {keyof typeof STATUSES} */ (status)];
    const lines = text.split('\n');
    lines[found.index] = lines[found.index].replace(/^- \[.\]/, `- [${mark}]`);
    try {
      fs.writeFileSync(file + '.tmp', lines.join('\n'));
      fs.renameSync(file + '.tmp', file);
    } catch (e) {
      if (typeof e?.errno !== 'number') throw e;
      fs.rmSync(file + '.tmp', { force: true }); // a failed write or rename leaves no temp file
      return fail(`cannot write ${file}: ${e.message}`);
    }
    print(`#${found.id}: ${statusName(found.mark)} → ${name}`);
    return 0;
  }
  if (found.mark !== ' ') return fail(`#${found.id} is ${statusName(found.mark)}, not Todo`);
  const dirty = dirtyTree(root);
  if (dirty) return fail(dirty);
  const s = slug(found.title);
  print(`ticket #${found.id}: ${found.title}`);
  print(`branch: ticket/${found.id}${s ? '-' + s : ''}`);
  return 0;
}
