// @ts-check
// `factory.mjs board | next | status | install | migrate | manifest`
// (F4.4, F4.5, F4.14 · F1.8, F1.9 · F1.10 · F3.7, F5.4, F5.5 · F5.2, F5.3, F5.6 · F8.1, F8.8, F5.7).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { JsonError, parseJson, readStrict, print, eprint } from './io.mjs';
import {
  BlueprintError, loadBlueprint, ROOT, BLUEPRINT, COMMAND_PREFIX, projectBlueprint, findProject, readStage, stageOrder, read, gitHead, readStatuses,
} from './project.mjs';
import { JOURNAL, journalLines, appendJournal, utcNow, locked, unlock, journalEvent } from './journal.mjs';
import { hardGates, computeBound, boundSubject, failedConditions } from './rules.mjs';
import { HOOK_MODES } from './hook.mjs';

/** @typedef {import('./project.mjs').Blueprint} Blueprint */

/** .claude/settings.json cannot be merged safely; it is left untouched. */
class SettingsError extends Error {
  /** @param {string} message */
  constructor(message) { super(message); this.name = 'SettingsError'; }
}
/** @typedef {import('./journal.mjs').JournalLine} JournalLine */

// --- board: per README stage — time spent, entries, blocked attempts, off-blueprint changes ---

/** @param {unknown} ts @returns {number|null} seconds of a journal `ts` (`2026-12-04T10:00:00Z`); null = unreadable */
export function epoch(ts) {
  if (typeof ts !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(ts)) return null;
  const ms = Date.parse(ts);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 19) + 'Z' !== ts ? null : ms / 1000;
}

/** @param {number} seconds @returns {string} `2d 3h`, `3h 5m`, `5m` or `<1m` */
export function duration(seconds) {
  const total = Math.floor(Math.trunc(seconds) / 60);
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return minutes ? minutes + 'm' : '<1m';
}

/** Per stage, in order of first appearance: [seconds, entries, blocked, off-blueprint]. A stage change = a line with `to`;
 * time in a stage runs to the next change, the last one to `now`. A block counts for the stage it happened in.
 * @param {JournalLine[]} lines @param {number} now seconds
 * @returns {[Map<string, number[]>, string|null, number]} rows, the journal's current stage, lines skipped */
function boardMetrics(lines, now) {
  /** @type {Map<string, number[]>} */
  const rows = new Map();
  /** @type {string|null} */
  let current = null;
  let since = 0;
  let skipped = 0;
  /** @param {string} name @returns {number[]} */
  const row = (name) => {
    if (!rows.has(name)) rows.set(name, [0, 0, 0, 0]);
    return /** @type {number[]} */ (rows.get(name));
  };
  for (const line of lines) {
    if (typeof line.to === 'string' && line.to) {
      const at = epoch(line.ts);
      if (at === null) { // a stage change without a readable time cannot be measured
        skipped++;
        continue;
      }
      if (current !== null) row(current)[0] += Math.max(0, at - since);
      const r = row(line.to);
      r[1]++;
      if (line.event === 'off-blueprint') r[3]++;
      current = line.to;
      since = at;
    } else if (line.event === 'block') {
      const stage = typeof line.stage === 'string' && line.stage ? line.stage : current;
      if (stage === null) skipped++;
      else row(stage)[2]++;
    }
  }
  if (current !== null) row(current)[0] += Math.max(0, now - since);
  return [rows, current, skipped];
}

/** `factory.mjs board`. F4.5: a missing journal or unreadable lines never hide the board. @returns {number} exit code */
export function cmdBoard() {
  const root = findProject(process.cwd());
  const [lines, unreadable] = root !== null ? journalLines(root) : [[], 0];
  const [rows, current, unmeasured] = boardMetrics(lines, Date.now() / 1000);
  const stage = (root !== null ? readStage(root) : null) || current;
  if (stage) print('Stage: ' + stage);
  if (!rows.size) {
    print('no journal');
  } else {
    print('\n| Stage | Time spent | Entries | Blocked | Off-blueprint |\n|---|---|---|---|---|');
    for (const [name, [seconds, entries, blocked, off]] of rows) {
      const mark = name === stage ? ' (now)' : ''; // the stage printed above, not the journal's
      print(`| ${name}${mark} | ${entries ? duration(seconds) : '—'} | ${entries} | ${blocked} | ${off} |`);
    }
  }
  const tokens = tokenRows(lines);
  if (tokens.size) {
    print('\n| Stage | Tokens | Cost units |\n|---|---|---|');
    const total = [0, 0];
    for (const [name, [count, cost]] of [...tokens, ['Total', total]]) {
      if (name !== 'Total') { total[0] += count; total[1] += cost; }
      print(`| ${name} | ${kilo(count)} | ${kilo(cost)} |`);
    }
  }
  const scores = root !== null ? scoreRows(read(root, 'specs/verify.md') || '') : new Map();
  if (scores.size) {
    print('\n| Scorer | Runs | Mean score | Passed |\n|---|---|---|---|');
    for (const [name, [runs, sum, passed]] of scores) print(`| ${name} | ${runs} | ${(sum / runs).toFixed(2)} | ${passed}/${runs} |`);
  }
  if (unreadable + unmeasured) print(`\nSkipped ${unreadable + unmeasured} unreadable journal line(s)`);
  return 0;
}

/** The rows of every `### Factory scores` table in verify.md, per scorer in order of first appearance:
 * [runs, sum of scores, passed]. A row whose score is not a number in [0, 1] is skipped.
 * @param {string} text verify.md @returns {Map<string, number[]>} */
export function scoreRows(text) {
  /** @type {Map<string, number[]>} */
  const out = new Map();
  let inside = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('#')) { inside = line.startsWith('### Factory scores'); continue; }
    if (!inside || !line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    const score = Number(cells[2]);
    if (cells.length < 4 || cells[0] === 'Scorer' || cells[2] === '' || !(score >= 0 && score <= 1)) continue;
    const r = out.get(cells[0]) || [0, 0, 0];
    r[0]++;
    r[1] += score;
    if (/^yes\b/i.test(cells[3])) r[2]++;
    out.set(cells[0], r);
  }
  return out;
}

/** @param {number} n @returns {string} `13.1k` */
const kilo = (n) => (n / 1000).toFixed(1) + 'k';

/** F4.14: per stage of the `tokens` lines, in order of first appearance: [tokens, cost units]; cost units = input + 1.25 ×
 * cache write + 0.1 × cache read + 5 × output. A line with a field that is not a finite number ≥ 0 is skipped.
 * @param {JournalLine[]} lines @returns {Map<string, number[]>} */
function tokenRows(lines) {
  /** @type {Map<string, number[]>} */
  const rows = new Map();
  for (const line of lines) {
    if (line.event !== 'tokens') continue;
    const n = ['in', 'cw', 'cr', 'out'].map((k) => line[k]);
    if (!n.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)) continue;
    const name = typeof line.stage === 'string' && line.stage ? line.stage : '—';
    const row = rows.get(name) || [0, 0];
    row[0] += n[0] + n[1] + n[2] + n[3];
    row[1] += n[0] + 1.25 * n[1] + 0.1 * n[2] + 5 * n[3];
    rows.set(name, row);
  }
  return rows;
}

// --- install: the hook entries and the journal Edit deny merged into .claude/settings.json ---

export const SETTINGS = '.claude/settings.json';
const HOOK_COMMAND = '"$CLAUDE_PROJECT_DIR"/.claude/hooks/factory.sh';
/** Event, matcher (null = every occurrence), hook mode. @type {[string, string|null, string][]} */
const HOOK_EVENTS = [
  ['UserPromptExpansion', null, 'guard'], ['PreToolUse', 'Skill', 'guard'], ['PreToolUse', 'Bash', 'bash'],
  ['PostToolUse', 'AskUserQuestion|Edit|Write', 'note'], ['Stop', null, 'note'], ['SessionStart', null, 'note'],
  ['SubagentStop', null, 'note'], // F4.12: a subagent's tokens
];
/** A factory entry: the command with a mode, or the old form without one (upgraded in place). */
export const FACTORY_COMMANDS = [HOOK_COMMAND, ...HOOK_MODES.map((m) => HOOK_COMMAND + ' ' + m)];
/** An Edit rule covers every file-edit tool. `/path` = relative to the project root; `./path` (old) = to the cwd. */
export const JOURNAL_DENY = 'Edit(/' + JOURNAL + ')';
export const JOURNAL_DENY_OLD = 'Edit(./' + JOURNAL + ')';

/** `parent[key]`, created empty when missing; a value of another type is never overwritten (SettingsError).
 * @param {Record<string, any>} parent @param {string} key @param {boolean} wantObject @param {string} where @returns {any} */
function child(parent, key, wantObject, where) {
  if (!Object.prototype.hasOwnProperty.call(parent, key)) parent[key] = wantObject ? {} : [];
  const value = parent[key];
  if (wantObject ? (typeof value !== 'object' || value === null || Array.isArray(value)) : !Array.isArray(value)) {
    throw new SettingsError(`${where} must be ${wantObject ? 'an object' : 'a list'}`);
  }
  return value;
}

/** @param {any[]} list @param {unknown} item */
const remove = (list, item) => { if (list.includes(item)) list.splice(list.indexOf(item), 1); };

/** Bring one event's factory entries to `specs` = [[matcher, mode], …], in place. An entry already as specified is kept;
 * an older one becomes the first spec still missing; one left over is dropped. A group that also holds a hook of the
 * project's own keeps its matcher: the factory entry moves to a new group.
 * @param {any[]} groups @param {string} event @param {[string|null, string][]} specs @returns {string[]} the changes */
function setFactoryHooks(groups, event, specs) {
  /** @type {[any, any[], any][]} [group, its handler list, handler] in file order */
  const old = [];
  for (const group of groups) {
    const handlers = Array.isArray(group?.hooks) ? group.hooks : [];
    for (const h of handlers) if (FACTORY_COMMANDS.includes(h?.command)) old.push([group, handlers, h]);
  }
  const missing = specs.filter(([matcher, mode]) => {
    const at = old.findIndex(([g, , h]) => (g.matcher ?? null) === matcher && h.command === HOOK_COMMAND + ' ' + mode);
    if (at >= 0) old.splice(at, 1);
    return at < 0;
  });
  /** @param {any} group @param {any[]} handlers @param {any} handler */
  const drop = (group, handlers, handler) => {
    remove(handlers, handler);
    if (!handlers.length) remove(groups, group);
  };
  const changes = [];
  const label = (/** @type {string|null} */ matcher) => 'hook ' + event + (specs.length > 1 ? ' ' + matcher : '');
  for (const [matcher, mode] of missing) {
    const command = HOOK_COMMAND + ' ' + mode;
    const entry = old.shift();
    if (entry && (entry[1].length === 1 || (entry[0].matcher ?? null) === matcher)) {
      const [group, , handler] = entry;
      handler.command = command;
      if (matcher === null) delete group.matcher;
      else group.matcher = matcher;
    } else {
      if (entry) drop(...entry);
      groups.push({ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command }] });
    }
    changes.push(label(matcher) + (entry ? ` (upgraded to \`${mode}\`)` : ''));
  }
  for (const entry of old) {
    drop(...entry);
    changes.push(`hook ${event} (duplicate entry removed)`);
  }
  return changes;
}

/** Add the missing factory entries and upgrade old ones, in place; the project's own entries are kept (F5.4) and a
 * rerun adds nothing. @param {unknown} settings @returns {string[]} the changes */
function mergeSettings(settings) {
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    throw new SettingsError('the top level must be an object');
  }
  const changes = [];
  const hooks = child(settings, 'hooks', true, 'hooks');
  for (const event of new Set(HOOK_EVENTS.map(([e]) => e))) {
    const groups = child(hooks, event, false, 'hooks.' + event);
    /** @type {[string|null, string][]} */
    const specs = HOOK_EVENTS.filter(([e]) => e === event).map(([, matcher, mode]) => [matcher, mode]);
    changes.push(...setFactoryHooks(groups, event, specs));
  }
  const deny = child(child(settings, 'permissions', true, 'permissions'), 'deny', false, 'permissions.deny');
  const at = deny.indexOf(JOURNAL_DENY_OLD);
  if (at >= 0) { // replaced in place, never kept beside the new form
    const kept = deny.filter((/** @type {unknown} */ rule) => rule !== JOURNAL_DENY_OLD);
    deny.splice(0, deny.length, ...kept);
    if (!deny.includes(JOURNAL_DENY)) deny.splice(at, 0, JOURNAL_DENY);
    changes.push(`deny ${JOURNAL_DENY} (replaced ${JOURNAL_DENY_OLD})`);
  } else if (!deny.includes(JOURNAL_DENY)) {
    deny.push(JOURNAL_DENY);
    changes.push('deny ' + JOURNAL_DENY);
  }
  return changes;
}

/** `factory.mjs install`. F5.5: settings that cannot be merged are left unchanged, exit 1. @returns {number} exit code */
export function cmdInstall() {
  const root = findProject(process.cwd()) || process.cwd();
  const file = path.join(root, SETTINGS);
  let changes;
  try {
    let settings = {}; // no file → empty settings; an empty file is not valid JSON (F5.5)
    if (fs.existsSync(file)) settings = parseJson(readStrict(file));
    changes = mergeSettings(settings);
    if (changes.length) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(settings, null, 2) + '\n');
      fs.renameSync(file + '.tmp', file);
    }
  } catch (e) {
    if (!(e instanceof JsonError || e instanceof SettingsError || typeof e?.errno === 'number')) throw e;
    eprint(`install error: ${file}: ${e.message} — file left unchanged`);
    return 1;
  }
  print(`${file}: ${changes.length ? 'added ' + changes.join(', ') : 'no change'}`);
  return 0;
}

// --- migrate: start a journal at the current stage; hard gates already passed → `migrated` approvals ---

/** @param {Blueprint} bp @returns {string[]} the README stages the blueprint knows: every stage a `sets` entry writes */
function readmeStages(bp) {
  const out = [];
  for (const stage of Object.values(bp.stages)) {
    for (const e of Array.isArray(stage?.sets) ? stage.sets : []) {
      if (typeof e?.stage === 'string' && !out.includes(e.stage)) out.push(e.stage);
    }
  }
  return out;
}

/** The hard gates the README stage is at or past: the gate's stage writes a README stage at or before the current one.
 * @param {Blueprint} bp @param {string} root @returns {string[]} */
function passedGates(bp, root) {
  const order = stageOrder(root);
  const now = order.indexOf(/** @type {string} */ (readStage(root)));
  if (now < 0) return [];
  const out = [];
  for (const stage of Object.values(bp.stages)) {
    if (typeof stage !== 'object' || stage === null || Array.isArray(stage)) continue;
    const written = Array.isArray(stage.sets) ? stage.sets.map((e) => e?.stage) : [];
    if (!written.some((w) => order.includes(w) && order.indexOf(w) <= now)) continue;
    const gates = typeof stage.gates === 'object' && stage.gates !== null && !Array.isArray(stage.gates) ? stage.gates : {};
    for (const [name, gate] of Object.entries(gates)) {
      if (gate?.hard === true) out.push(name);
    }
  }
  return out;
}

/** `factory.mjs migrate` (F5.2, F5.3, F5.6). @returns {number} exit code */
export function cmdMigrate() {
  const root = findProject(process.cwd());
  if (root === null) {
    eprint('migrate error: no specs/README.md at or above ' + process.cwd());
    return 1;
  }
  const now = readStage(root);
  if (now === null) {
    eprint('migrate error: no bold stage on the specs/README.md stage line');
    return 1;
  }
  let bp;
  try {
    bp = projectBlueprint(root);
  } catch (e) {
    if (!(e instanceof BlueprintError)) throw e;
    eprint('migrate error: blueprint error: ' + e.message);
    return 1;
  }
  const known = readmeStages(bp);
  if (!known.includes(now)) { // F5.6: checked before the journal file is touched
    eprint(`migrate error: stage ${JSON.stringify(now)} of specs/README.md is unknown to the blueprint (known: `
      + `${known.join(', ')}) — no journal written`);
    return 1;
  }
  const done = [];
  const unbound = [];
  try {
    const lock = locked(root);
    try {
      if ((read(root, JOURNAL) || '').trim()) { // an existing journal is never rewritten or added to
        print(JOURNAL + ': journal exists — no change');
        return 0;
      }
      const ts = utcNow();
      const gates = hardGates(bp);
      appendJournal(root, { ts, event: 'transition', from: null, to: now, sha: gitHead(root) });
      for (const name of passedGates(bp, root)) {
        const bound = computeBound(gates.get(name), root);
        if (bound === null) { // an approval tied to nothing would never be valid
          unbound.push(`${name} (${boundSubject(gates.get(name))} is missing)`);
          continue;
        }
        appendJournal(root, { ts, event: 'migrated', stage: now, gate: name, bound });
        done.push(name);
      }
    } finally {
      unlock(lock);
    }
  } catch (e) {
    if (typeof e?.errno !== 'number') throw e;
    eprint(`migrate error: ${JOURNAL}: ${e.message}`);
    return 1;
  }
  print(`${JOURNAL}: started at stage ${now} · migrated approvals: ${done.join(', ') || 'none'}`);
  if (unbound.length) print('not migrated, the user approves again: ' + unbound.join(', '));
  return 0;
}

// --- next: a stage's transitions, so a skill names its next command without reading the whole blueprint (F1.8) ---

/** @param {string} command @param {string[]} args `<stage> [<blueprint.json>]`
 * @returns {{bp: import('./project.mjs').Blueprint, stage: import('./project.mjs').Stage} | null} null = reported, exit 1 */
function namedStage(command, args) {
  if (!args.length) {
    eprint(`usage: factory.mjs ${command} <stage> [<blueprint.json>]`);
    return null;
  }
  const [name, file = path.join(ROOT, BLUEPRINT)] = args;
  let bp;
  try {
    bp = loadBlueprint(file);
  } catch (e) {
    if (!(e instanceof BlueprintError)) throw e;
    eprint('blueprint error: ' + e.message);
    return null;
  }
  const stage = Object.prototype.hasOwnProperty.call(bp.stages, name) ? bp.stages[name] : undefined;
  if (typeof stage !== 'object' || stage === null) {
    eprint(`unknown stage: ${name} (stages: ${Object.keys(bp.stages).join(', ')})`);
    return null;
  }
  return { bp, stage };
}

/** `factory.mjs next <stage> [<blueprint.json>]`: one line per `stages.<stage>.to` entry — `/<stage> — <when>`; an entry
 * without a target stage prints `— (end) — <when>`. Inside a project a transition whose `requires` all hold is marked
 * `▶ ` (F1.9); one without `requires` never is. @param {string[]} args @returns {number} exit code */
export function cmdNext(args) {
  const named = namedStage('next', args);
  if (named === null) return 1;
  const { bp, stage } = named;
  const root = findProject(process.cwd());
  for (const t of Array.isArray(stage.to) ? stage.to : []) {
    const when = typeof t?.when === 'string' ? t.when : '';
    const holds = root !== null && Array.isArray(t?.requires) && t.requires.length > 0 && !failedConditions(t, root, bp).length;
    print((holds ? '▶ ' : '') + (typeof t?.stage === 'string' && t.stage ? COMMAND_PREFIX + t.stage : '— (end)') + ' — ' + when);
  }
  return 0;
}

/** `factory.mjs gates <stage> [<blueprint.json>]`: one line per gate — `<name> · hard | soft [· no Recommended] — <when>`;
 * a gate with `default_when` adds `  default: <when>` (it holds → the Recommended option, one report line, no question).
 * @param {string[]} args @returns {number} exit code */
export function cmdGates(args) {
  const named = namedStage('gates', args);
  if (named === null) return 1;
  const gates = named.stage.gates;
  for (const [name, gate] of typeof gates === 'object' && gates !== null ? Object.entries(gates) : []) {
    const kind = gate?.hard === true ? 'hard' : 'soft' + (gate?.recommended === false ? ' · no Recommended' : '');
    print(`${name} · ${kind} — ${typeof gate?.when === 'string' ? gate.when : ''}`);
    if (typeof gate?.default_when?.when === 'string') print('  default: ' + gate.default_when.when);
  }
  return 0;
}

// --- status: one README Artifacts row (and the Stage line), so a skill never hand-edits README (F1.10) ---

/** The status words of the README Artifacts table (FACTORY.md → statuses). */
export const STATUSES = ['—', 'draft', 'confirmed', 'skipped', 'outdated'];

/** `factory.mjs status <artifact> <status> [<stage>]`. Unknown artifact, status or stage → nothing written, exit 1.
 * @param {string[]} args @returns {number} exit code */
export function cmdStatus(args) {
  if (args.length < 2 || args.length > 3) {
    eprint('usage: factory.mjs status <artifact> <status> [<stage>]');
    return 1;
  }
  const [artifact, status, stage] = args;
  const root = findProject(process.cwd());
  if (root === null) {
    eprint('status error: not a factory project (no specs/README.md at or above ' + process.cwd() + ')');
    return 1;
  }
  if (!Object.prototype.hasOwnProperty.call(readStatuses(root), artifact)) {
    eprint(`unknown artifact: ${artifact} (README rows: ${Object.keys(readStatuses(root)).join(', ')})`);
    return 1;
  }
  if (!STATUSES.includes(status)) {
    eprint(`unknown status: ${status} (statuses: ${STATUSES.join(', ')})`);
    return 1;
  }
  if (stage !== undefined && !stageOrder(root).includes(stage)) {
    eprint(`unknown stage: ${stage} (README stages: ${stageOrder(root).join(', ')})`);
    return 1;
  }
  const file = path.join(root, 'specs', 'README.md');
  const lines = readStrict(file).split('\n');
  let inArtifacts = false;
  let inStage = false;
  let stageDone = stage === undefined;
  const out = lines.map((line) => {
    if (line.startsWith('## ')) {
      inArtifacts = line.slice(3).trim() === 'Artifacts';
      inStage = line.slice(3).trim() === 'Stage';
      return line;
    }
    if (inArtifacts && line.trim().startsWith('|') && line.includes('[' + artifact + ']')) {
      const cells = line.split('|');
      cells[cells.length - 2] = ' ' + status + ' '; // the last cell between pipes
      return cells.join('|');
    }
    if (inStage && !stageDone && line.includes('→') && line.includes('**')) {
      stageDone = true;
      return line.split('→').map((part) => {
        const name = part.trim().replace(/^\*\*|\*\*$/g, '');
        const lead = part.match(/^\s*/)?.[0] ?? '';
        const tail = part.match(/\s*$/)?.[0] ?? '';
        return lead + (name === stage ? '**' + name + '**' : name) + tail;
      }).join('→');
    }
    return line;
  });
  fs.writeFileSync(file + '.tmp', out.join('\n'));
  fs.renameSync(file + '.tmp', file);
  journalEvent({ cwd: root }); // a stage change is journaled at once (F4.1)
  print(`specs/README.md: ${artifact} = ${status}${stage === undefined ? '' : ' · stage ' + stage}`);
  return 0;
}

// --- manifest: the factory files a project holds unchanged, with checksums (the input of `uninstall`) ---

export const MANIFEST = '.claude/factory-manifest.json';
export const AGENTS = 'AGENTS.md';
/** What the factory owns in a project: these files, and every file under these folders. */
export const OWNED_FILES = ['blueprint.json', 'FACTORY.md', 'CLAUDE.md'];
export const OWNED_DIRS = ['.claude/skills', '.claude/agents', '.claude/hooks', 'specs/templates']; // F5.7: agents
/** Delivery skills kept in specs/templates/ of the factory repo: never part of a project. */
const NOT_SHIPPED = /^specs\/templates\/factory-(?:start|upgrade|remove)\//;

/** @param {Buffer|string} data @returns {string} sha256, hex */
export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

/** @param {string} file @returns {Buffer|null} the bytes of a regular file; null = missing, unreadable, a link or a folder */
export function fileBytes(file) {
  try {
    return fs.lstatSync(file).isFile() ? fs.readFileSync(file) : null;
  } catch (e) {
    if (typeof e?.errno !== 'number') throw e;
    return null;
  }
}

/** @param {string} text AGENTS.md @returns {string} the text without `## Stack & commands` (heading to the next `## ` or the end) */
export function agentsRules(text) {
  const lines = text.split('\n');
  const from = lines.findIndex((l) => l.trimEnd() === '## Stack & commands');
  if (from < 0) return text;
  const next = lines.findIndex((l, i) => i > from && l.startsWith('## '));
  return [...lines.slice(0, from), ...(next < 0 ? [] : lines.slice(next))].join('\n');
}

/** @param {string} dir @param {string} rel a folder of `dir`, `/`-separated @returns {string[]} its regular files, as paths from `dir` */
function filesUnder(dir, rel) {
  let entries;
  try {
    entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
  } catch (e) {
    if (typeof e?.errno !== 'number') throw e;
    return [];
  }
  const out = [];
  for (const entry of entries) {
    const child = rel + '/' + entry.name;
    if (entry.isDirectory()) out.push(...filesUnder(dir, child));
    else if (entry.isFile()) out.push(child);
  }
  return out;
}

/** @param {string} copy the factory copy dir @returns {string[]} the factory-owned files it holds, sorted */
function ownedFiles(copy) {
  const out = OWNED_FILES.filter((rel) => fileBytes(path.join(copy, rel)) !== null);
  for (const dir of OWNED_DIRS) out.push(...filesUnder(copy, dir).filter((rel) => !NOT_SHIPPED.test(rel)));
  return out.sort();
}

/** `factory.mjs manifest <factory copy dir>` (F8.1). F8.8: a copy dir that is missing or holds no factory file → nothing
 * is written, exit 1. @param {string[]} args @returns {number} exit code */
export function cmdManifest(args) {
  if (args.length !== 1 || !args[0]) {
    eprint('manifest error: usage: factory.mjs manifest <factory copy dir> — no manifest written');
    return 1;
  }
  const copy = path.resolve(args[0]);
  const root = findProject(process.cwd()) || process.cwd();
  const file = path.join(root, MANIFEST);
  try {
    const owned = ownedFiles(copy);
    if (!owned.length) {
      eprint(`manifest error: ${args[0]}: the factory copy dir is missing or holds no factory file — no manifest written`);
      return 1;
    }
    /** @type {Record<string, string>} */
    const files = {};
    for (const rel of owned) { // recorded only when the project's file equals the factory's copy
      const [mine, theirs] = [root, copy].map((dir) => fileBytes(path.join(dir, rel)));
      if (mine !== null && theirs !== null && mine.equals(theirs)) files[rel] = sha256(mine);
    }
    const [mine, theirs] = [root, copy].map((dir) => fileBytes(path.join(dir, AGENTS)));
    const rules = mine !== null && theirs !== null ? agentsRules(mine.toString('utf8')) : null;
    const same = rules !== null && rules === agentsRules(/** @type {Buffer} */ (theirs).toString('utf8'));
    const manifest = { version: 1, files, agents_rules: same ? sha256(/** @type {string} */ (rules)) : null };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(manifest, null, 2) + '\n');
    fs.renameSync(file + '.tmp', file);
    print(`${file}: ${Object.keys(files).length} file(s) recorded`);
    return 0;
  } catch (e) {
    if (typeof e?.errno !== 'number') throw e;
    try {
      fs.unlinkSync(file + '.tmp'); // a failed write or rename leaves no temp file
    } catch (e2) {
      if (typeof e2?.errno !== 'number') throw e2;
    }
    eprint(`manifest error: ${file}: ${e.message}`);
    return 1;
  }
}
