// @ts-check
// The project: blueprint.json (load, check — F1.5, F1.6), the specs lint (F1.11) and readers of specs/, AGENTS.md, git.
// Never written here.
import fs from 'node:fs';
import path from 'node:path';
import childProcess from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JsonError, parseJson, readStrict, print, eprint } from './io.mjs';

/** blueprint.json is missing, not valid JSON, or not the expected shape. */
export class BlueprintError extends Error {
  /** @param {string} message */
  constructor(message) { super(message); this.name = 'BlueprintError'; }
}

/** @param {string} s @param {string} chars @returns {string} `s` without leading and trailing `chars` */
export function trimChars(s, chars) {
  let a = 0;
  let b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
}

/** A file's text (`\r\n` and `\r` as `\n`), or null when it is missing or unreadable; an invalid UTF-8 byte becomes
 * U+FFFD. @param {string} file @returns {string|null} */
function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
  } catch {
    return null;
  }
}

/**
 * @typedef {{ predicate?: string, check?: string, in?: unknown[], not_in?: unknown[], stages?: unknown[],
 *   artifact?: string, gate?: string, negate?: boolean }} Requirement  an item of a `requires` list
 * @typedef {{ hard?: boolean, requires?: Requirement[], binds?: { type?: string, file?: string } | null }} Gate
 * @typedef {{ stage?: string, from?: string[] }} SetsEntry  a README stage a stage writes, and from which stages
 * @typedef {{ skill?: string, guarded?: boolean, requires?: Requirement[], sets?: SetsEntry[],
 *   gates?: Record<string, Gate>, to?: Transition[] }} Stage
 * @typedef {{ stage?: string, when?: string, requires?: Requirement[] }} Transition  `requires` (F1.9): only marks `next`
 * @typedef {{ start?: string, entries?: { command?: string, stage?: string }[], stages: Record<string, Stage> }} Blueprint
 * @typedef {Record<string, any>} HookEvent  a Claude Code hook event, as read from stdin
 */

/** Root of this runtime: the plugin, two folders above `runtime/factory/`; a v2 project, three above `.claude/hooks/factory/`. */
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, ...(path.basename(path.dirname(HERE)) === 'hooks' ? ['..', '..', '..'] : ['..', '..']));
export const BLUEPRINT = 'blueprint.json';
/** F9.6: how a stage command is typed — `/sf:<stage>` from the plugin, `/<stage>` from a v2 project's copy. */
export const COMMAND_PREFIX = path.basename(path.dirname(HERE)) === 'hooks' ? '/' : '/sf:';

/** @param {string} [file] @returns {Blueprint} — missing, not valid JSON, or no `stages` object → BlueprintError */
export function loadBlueprint(file = path.join(ROOT, BLUEPRINT)) {
  let data;
  try {
    data = parseJson(readStrict(file));
  } catch (e) {
    if (!(e instanceof JsonError || typeof e?.errno === 'number')) throw e;
    throw new BlueprintError(file + ': ' + e.message);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)
    || typeof data.stages !== 'object' || data.stages === null || Array.isArray(data.stages)) {
    throw new BlueprintError(file + ': no `stages` object');
  }
  return /** @type {Blueprint} */ (data);
}

/** F9.4: the blueprint a project uses — its own `blueprint.json` if present, else the plugin's.
 * @param {string} root @returns {{file: string, owner: 'project' | 'plugin'}} */
export function blueprintFile(root) {
  const own = path.join(root, BLUEPRINT);
  return fs.existsSync(own) ? { file: own, owner: 'project' } : { file: path.join(ROOT, BLUEPRINT), owner: 'plugin' };
}

/** @param {string} root @returns {Blueprint} the blueprint the project uses — BlueprintError as loadBlueprint */
export const projectBlueprint = (root) => loadBlueprint(blueprintFile(root).file);

/** @param {unknown} v @returns {string} a value as shown in a message */
export const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v === undefined ? null : v));

/** @param {unknown} stage @returns {unknown[]} the stage names its `to` transitions point at */
function targets(stage) {
  const to = typeof stage === 'object' && stage !== null && !Array.isArray(stage) ? stage.to : null;
  return Array.isArray(to) ? to.filter((t) => typeof t === 'object' && t !== null && !Array.isArray(t)).map((t) => t.stage) : [];
}

/** @param {unknown} name @param {object} stages @returns {name is string} a known stage; any non-string is unknown */
const known = (name, stages) => typeof name === 'string' && Object.prototype.hasOwnProperty.call(stages, name);

/** @param {unknown} obj @returns {[string, any][]} entries sorted by key; not an object → none */
const sortedEntries = (obj) => (typeof obj === 'object' && obj !== null && !Array.isArray(obj)
  ? Object.entries(obj).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) : []);

/** F1.5: unknown targets, stages unreachable from the start, stages without a transition, unreadable lists.
 * @param {Blueprint} bp @returns {string[]} the findings */
export function checkBlueprint(bp) {
  const stages = bp.stages;
  const findings = [];
  if (!known(bp.start, stages)) findings.push('start: unknown stage ' + JSON.stringify(bp.start ?? null));
  const entries = Array.isArray(bp.entries) ? bp.entries.filter((e) => typeof e === 'object' && e !== null && !Array.isArray(e))
    : [];
  for (const e of entries) {
    if (!known(e.stage, stages)) findings.push(`entry ${JSON.stringify(e.command ?? null)}: unknown stage ${JSON.stringify(e.stage ?? null)}`);
  }
  for (const [name, stage] of Object.entries(stages)) {
    const to = targets(stage);
    if (!to.length) findings.push(name + ': stage without a transition');
    for (const t of to) if (!known(t, stages)) findings.push(`${name}: transition to unknown stage ${JSON.stringify(t ?? null)}`);
    if (typeof stage !== 'object' || stage === null || Array.isArray(stage)) continue;
    if ('requires' in stage && !Array.isArray(stage.requires)) findings.push(name + ': `requires` is not a list'); // F2.2
    (Array.isArray(stage.to) ? stage.to : []).forEach((t, i) => {
      if (typeof t === 'object' && t !== null && 'requires' in t && !Array.isArray(t.requires)) {
        findings.push(`${name}: to[${i}]: \`requires\` is not a list`); // F1.9: never marks
      }
    });
    for (const [gateName, gate] of sortedEntries(stage.gates)) {
      if (typeof gate === 'object' && gate !== null && 'requires' in gate && !Array.isArray(gate.requires)) {
        findings.push(`${name}: gate ${gateName}: \`requires\` is not a list`); // never opens (F2.2)
      }
    }
    (Array.isArray(stage.sets) ? stage.sets : []).forEach((entry, i) => {
      if (!Array.isArray(entry?.from)) findings.push(`${name}: sets[${i}] without a \`from\` list`); // F4.3
    });
  }
  // Reachable: from the start, plus the stages a command enters directly (`entries`).
  const todo = [bp.start, ...entries.map((e) => e.stage)].filter((s) => known(s, stages));
  const seen = new Set();
  while (todo.length) {
    const s = todo.pop();
    if (seen.has(s)) continue;
    seen.add(s);
    for (const t of targets(stages[s])) if (known(t, stages)) todo.push(t);
  }
  for (const name of Object.keys(stages)) if (!seen.has(name)) findings.push(name + ': stage unreachable from the start');
  return findings;
}

// --- specs lint (F1.11): what an agent cannot see by reading — long lines, mojibake, invalid UTF-8, line budgets ---

const MAX_LINE = 160;
/** UTF-8 read as Latin-1 / cp1252 (`Ã©`, `â€”`, `â¥`), or the replacement character. */
const MOJIBAKE_RE = /[ÃÂâ][\u0080-\u00BF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018-\u201E\u2020-\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]{1,2}|\uFFFD/u;

/** @param {string} c @returns {string} an invisible control character as `\u0089` */
const escape = (c) => '\\u' + c.codePointAt(0).toString(16).padStart(4, '0');

/** Line budgets of FACTORY.md: `X.md` (≤ N…) where N counts lines (no unit word after it); the loosest number of
 * that parenthesis (agent / small variants) is the budget. @param {string} text FACTORY.md @returns {Map<string, number>} */
export function lineBudgets(text) {
  const out = new Map();
  for (const m of text.matchAll(/`?([A-Za-z][\w.-]*\.md)`? \(≤ (\d+)(?![\d]| ?[A-Za-z])([^)\n]*)/gu)) {
    const numbers = [m[2], ...[...m[3].matchAll(/≤ (\d+)/gu)].map((n) => n[1])].map(Number);
    out.set(m[1], Math.max(out.get(m[1]) || 0, ...numbers));
  }
  return out;
}

/** @param {string} root a project @returns {string[]} the findings of `specs/*.md` (not specs/sources/, specs/templates/) */
export function lintSpecs(root) {
  const factory = readText(path.join(root, 'FACTORY.md')) ?? readText(path.join(ROOT, 'FACTORY.md')) ?? '';
  const budgets = lineBudgets(factory);
  const findings = [];
  const dir = path.join(root, 'specs');
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const rel = 'specs/' + name;
    let text;
    try {
      text = readStrict(path.join(dir, name));
    } catch (e) {
      if (e instanceof JsonError) findings.push(rel + ': not valid UTF-8');
      else if (typeof e?.errno !== 'number') throw e;
      continue;
    }
    const lines = text.replace(/\n$/, '').split('\n');
    const budget = budgets.get(name);
    if (budget !== undefined && lines.length > budget) findings.push(`${rel}: ${lines.length} lines (budget ${budget}, FACTORY.md)`);
    lines.forEach((line, i) => {
      const length = [...line].length; // characters, not UTF-16 units or bytes (Rule 5)
      if (length > MAX_LINE) findings.push(`${rel}:${i + 1}: ${length} chars (max ${MAX_LINE})`);
      const bad = MOJIBAKE_RE.exec(line);
      if (bad) findings.push(`${rel}:${i + 1}: mojibake "${bad[0].replace(/[\u0000-\u001f\u007f-\u009f]/gu, escape)}"`);
    });
  }
  return findings;
}

/** `factory.mjs check [<blueprint.json>]`; no argument inside a project → also the specs lint (F1.11).
 * @param {string[]} args @returns {number} exit code */
export function cmdCheck(args) {
  const root = args.length ? null : findProject(process.cwd());
  const used = args.length ? { file: args[0], owner: null } : root ? blueprintFile(root) : { file: path.join(ROOT, BLUEPRINT), owner: 'plugin' };
  const file = used.file;
  const label = used.owner ? `${file} (${used.owner})` : file;
  let bp;
  try {
    bp = loadBlueprint(file);
  } catch (e) {
    if (!(e instanceof BlueprintError)) throw e;
    eprint('blueprint error: ' + e.message);
    return 1;
  }
  const findings = checkBlueprint(bp);
  for (const line of findings) print(line);
  if (findings.length) {
    eprint(`${file}: ${findings.length} finding(s)`);
    return 1;
  }
  print(`${label}: ok — ${Object.keys(bp.stages).length} stages`);
  if (root === null) return 0;
  const lint = lintSpecs(root);
  for (const line of lint) print(line);
  if (lint.length) eprint(`${lint.length} finding(s) in specs/`);
  return lint.length ? 1 : 0;
}

// --- Readers of the project state ---

/** @param {string} root @param {string} rel @returns {string|null} */
export const read = (root, rel) => readText(path.join(root, rel));

/** Nearest folder at or above `cwd` with specs/README.md; null = not a factory project (F2.5).
 * @param {string} cwd @returns {string|null} */
export function findProject(cwd) {
  let d = path.resolve(cwd);
  for (;;) {
    if (readText(path.join(d, 'specs', 'README.md')) !== null) return d;
    const parent = path.dirname(d);
    if (parent === d) return null;
    d = parent;
  }
}

/** @param {HookEvent} event @returns {string|null} the project of the event's `cwd` (else of this process) */
export const eventProject = (event) => findProject(typeof event.cwd === 'string' ? event.cwd : process.cwd());

/** @param {HookEvent} event @returns {unknown} the typed command's name, or the skill of an agent Skill call */
export const eventName = (event) => (event.hook_event_name === 'UserPromptExpansion'
  ? event.command_name : event.tool_input?.skill);

/** @param {string} text @param {string} heading @returns {string[]} the lines under `## <heading>` up to the next `## ` */
export function section(text, heading) {
  const out = [];
  let inside = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) inside = line.slice(3).trim() === heading;
    else if (inside) out.push(line);
  }
  return out;
}

/** @param {string} root @returns {string[]} the lines of the README `## Stage` section */
const stageLines = (root) => section(read(root, 'specs/README.md') || '', 'Stage');

/** @param {string} root @returns {string|null} the bold stage on the README stage line: `idea → **briefed** → …` */
export function readStage(root) {
  for (const line of stageLines(root)) {
    const m = /\*\*([^*]+)\*\*/.exec(line);
    if (m && line.includes('→')) return m[1].trim();
  }
  return null;
}

/** @param {string} root @returns {string[]} the stage names of the README stage line, in its order */
export function stageOrder(root) {
  for (const line of stageLines(root)) {
    if (line.includes('→') && line.includes('**')) return line.split('→').map((name) => trimChars(name, ' *\t'));
  }
  return [];
}

/** README artifact table `| [X.md](X.md) | answers | status |`. @param {string} root @returns {Record<string, string>} */
export function readStatuses(root) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const line of section(read(root, 'specs/README.md') || '', 'Artifacts')) {
    const cells = trimChars(line.trim(), '|').split('|').map((c) => c.trim());
    const m = /^\[([^\]]+)\]/.exec(cells[0]);
    if (m && cells.length >= 3) out[m[1]] = trimChars(cells[cells.length - 1], '`');
  }
  return out;
}

/** @param {string} root @param {string} artifact @returns {string|null} `Verdict:` of the last `## Round` of a round log */
export function readLastVerdict(root, artifact) {
  const text = read(root, 'specs/' + artifact) || '';
  const rounds = [...text.matchAll(/^## Round(?![\p{L}\p{N}_])/gmu)];
  if (!rounds.length) return null;
  const last = rounds[rounds.length - 1];
  const m = /^Verdict:\s*(\S+)/mu.exec(text.slice(/** @type {number} */ (last.index) + last[0].length));
  return m ? m[1] : null;
}

/** @param {string} root @returns {string|null} `size:` of the PRODUCT.md header (its first 5 lines) */
export function readProductSize(root) {
  const head = (read(root, 'specs/PRODUCT.md') || '').split('\n').slice(0, 5).join('\n');
  const m = /(?<![\p{L}\p{N}_])size:\s*([A-Za-z]+)/u.exec(head);
  return m ? m[1] : null;
}

/** @param {string} root @returns {boolean} tasks.md has tasks and every one is ticked `- [x]` */
export function readTasksAllTicked(root) {
  const marks = [...(read(root, 'specs/tasks.md') || '').matchAll(/^- \[(.)\] /gmu)];
  return marks.length > 0 && marks.every((m) => m[1] === 'x');
}

/** @param {string} root @returns {string|null} the commit at HEAD; null = no git, no commit */
export function gitHead(root) {
  const r = childProcess.spawnSync('git', ['-C', root, 'rev-parse', '--verify', 'HEAD'],
    { stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000, encoding: 'utf8' });
  return (!r.error && r.status === 0 && r.stdout.trim()) || null;
}
