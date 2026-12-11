// @ts-check
// Rules: entry conditions (F2), hard gates and approvals (F3), the Deploy command guard (F3.5),
// never merge a pull request / force-push (F6.10).
import crypto from 'node:crypto'; // called as crypto.createHash: a test replaces it to simulate an internal failure
import {
  BlueprintError, COMMAND_PREFIX, trimChars, projectBlueprint, show, read, section, eventProject, eventName, readStage, readStatuses,
  readLastVerdict, readProductSize, readTasksAllTicked, gitHead,
} from './project.mjs';
import { JOURNAL, journalLines, appendJournal, utcNow } from './journal.mjs';

/**
 * @typedef {import('./project.mjs').Blueprint} Blueprint
 * @typedef {import('./project.mjs').Stage} Stage
 * @typedef {import('./project.mjs').Gate} Gate
 * @typedef {import('./project.mjs').Requirement} Requirement
 * @typedef {import('./project.mjs').HookEvent} HookEvent
 */

// --- Conditions: a stage's or gate's `requires` against specs/ ---

/** @param {string|null} value @param {Requirement} req @returns {string|null} null when `value` meets `in` / `not_in` */
function member(value, req) {
  const shown = value === null ? 'missing' : value;
  if (Array.isArray(req.in) && !req.in.includes(value)) return `is ${shown} (needs ${req.in.map(show).join(' | ')})`;
  if (Array.isArray(req.not_in) && req.not_in.includes(value)) {
    return `is ${shown} (must not be ${req.not_in.map(show).join(' | ')})`;
  }
  return null;
}

/** @param {unknown} req @returns {req is Requirement} value lists are lists, `artifact` is a string where needed */
function wellFormed(req) {
  if (typeof req !== 'object' || req === null || Array.isArray(req)) return false;
  if (['in', 'not_in', 'stages'].some((k) => k in req && !Array.isArray(req[k]))) return false;
  if ('negate' in req && typeof req.negate !== 'boolean') return false;
  if (req.predicate === 'stage_in' && !('stages' in req)) return false;
  if (req.predicate === 'artifact_status' || req.predicate === 'last_round_verdict' || 'artifact' in req) {
    return typeof req.artifact === 'string';
  }
  return true;
}

/** @param {unknown} req @param {string} root @param {Blueprint} bp @returns {string|null} null when it holds, else why not */
function failedCondition(req, root, bp) {
  if (req?.check === 'judgement') return null; // F2.4: the agent decides, never a block
  if (!wellFormed(req)) return 'unreadable condition ' + JSON.stringify(req);
  const failed = predicateFails(req, root, bp);
  if (req.negate !== true) return failed;
  return failed === null ? `${show(req.predicate ?? null)} holds (must not)` : null; // `negate`: a transition's "not …"
}

/** @param {Requirement} req well-formed @param {string} root @param {Blueprint} bp @returns {string|null} null when it holds */
function predicateFails(req, root, bp) {
  const kind = req.predicate;
  if (kind === 'stage_in') {
    const stage = readStage(root);
    const stages = /** @type {unknown[]} */ (req.stages);
    return stages.includes(stage) ? null : `stage is ${stage || 'missing'} (needs ${stages.map(show).join(' | ')})`;
  }
  if (kind === 'artifact_status') {
    const status = readStatuses(root);
    const bad = member(Object.prototype.hasOwnProperty.call(status, req.artifact) ? status[req.artifact] : null, req);
    return bad && `${req.artifact} status ${bad}`;
  }
  if (kind === 'last_round_verdict') {
    const bad = member(readLastVerdict(root, /** @type {string} */ (req.artifact)), req);
    return bad && `${req.artifact} last round verdict ${bad}`;
  }
  if (kind === 'product_size') {
    const bad = member(readProductSize(root), req);
    return bad && 'PRODUCT size ' + bad;
  }
  if (kind === 'tasks_all_ticked') return readTasksAllTicked(root) ? null : 'tasks.md has unticked tasks';
  if (kind === 'approval') return invalidApproval(bp, req.gate, root); // F3.5
  return 'unknown predicate ' + JSON.stringify(kind ?? null);
}

/** @param {unknown} stage a stage or a gate @param {string} root @param {Blueprint} bp @returns {string[]} the failed ones */
export function failedConditions(stage, root, bp) {
  if (typeof stage !== 'object' || stage === null || !('requires' in stage)) return [];
  if (!Array.isArray(stage.requires)) return ['unreadable condition requires ' + JSON.stringify(stage.requires)]; // F2.2
  return stage.requires.map((r) => failedCondition(r, root, bp)).filter((f) => f !== null && f !== '');
}

// --- Hard gates: what an approval is bound to, and whether it still holds (F3.3, F3.4) ---

/** @param {Blueprint} bp @returns {Map<string, Gate>} every stage gate with `hard: true`, by name */
export function hardGates(bp) {
  const out = new Map();
  for (const stage of Object.values(bp.stages)) {
    const gates = stage?.gates;
    if (typeof gates !== 'object' || gates === null || Array.isArray(gates)) continue;
    for (const [name, gate] of Object.entries(gates)) if (gate?.hard === true) out.set(name, gate);
  }
  return out;
}

/** @param {string} text @returns {string} */
const sha256 = (text) => 'sha256:' + crypto.createHash('sha256').update(text, 'utf8').digest('hex');

/** @param {string[]} lines @param {string} name @returns {string} the first inline `<name>: <value>` (ends at ` · `); '' = none */
function inlineValue(lines, name) {
  const escaped = name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  const m = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}:[ \\t]*([^·\\n]*)`, 'u').exec(lines.join('\n'));
  return m ? m[1].trim().replace(/\s+/g, ' ') : '';
}

const NO_NAME = ['', 'none', '—', '-', 'TODO'];

/** The names a section lists, sorted: the first column of its table (header row dropped), else the first word of
 * each bullet; `none` / `—` / an empty or missing section → none. @param {string[]} lines @returns {string[]} */
function listedNames(lines) {
  const rows = [];
  const bullets = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('|')) {
      const cells = line.split(/(?<!\\)\|/).slice(1).map((c) => c.trim());
      if (cells[cells.length - 1] === '') cells.pop();
      if (cells.length && cells.every((c) => /^:?-+:?$/.test(c))) rows.pop(); // the row above the rule is the header
      else rows.push((cells[0] || '').trim().replace(/\s+/g, ' '));
    } else if (/^[-*] /.test(line)) {
      bullets.push(trimChars(line.slice(2).trim().split(/\s+/)[0] || '', '`*,;:'));
    }
  }
  return (rows.length ? rows : bullets).filter((name) => !NO_NAME.includes(name)).sort();
}

/** F3.3: the tech-overview.md facts a stack & architecture approval is bound to — Runtime, Storage, Dependencies
 * packages, Component names, External API names, Deploy target. Any other edit leaves the approval as it was.
 * @param {string} text @returns {string} */
function gateFacts(text) {
  const context = section(text, 'Context');
  const deploy = inlineValue(section(text, 'Run & deploy'), 'Deploy target') || inlineValue(text.split('\n'), 'Deploy target');
  const out = ['Runtime: ' + inlineValue(context, 'Runtime'), 'Storage: ' + inlineValue(context, 'Storage')];
  for (const [label, heading] of [['Package', 'Dependencies'], ['Component', 'Components'], ['External API', 'External APIs']]) {
    for (const name of listedNames(section(text, heading))) out.push(label + ': ' + name);
  }
  out.push('Deploy target: ' + deploy);
  return out.join('\n');
}

/** The PRODUCT.md facts a product approval is bound to: the header `type` and `size`, every EARS / eval line
 * (`- F<n>.<m> …`, `- E<n> …`), the `## Agent behavior` and `## Out of scope` bullets — each whitespace-collapsed,
 * sorted. The version, date, one-liner, stories, headings, scenario and After MVP are not facts.
 * @param {string} text @returns {string} */
function productFacts(text) {
  const lines = text.split('\n');
  const head = lines.slice(0, 6);
  const norm = (/** @type {string} */ l) => l.trim().replace(/\s+/g, ' ');
  const bullets = (/** @type {string} */ heading) => section(text, heading).filter((l) => /^\s*[-*] /.test(l)).map(norm);
  const criteria = lines.filter((l) => /^\s*[-*] (F\d+\.\d+|E\d+)\b/.test(l)).map(norm);
  const facts = [...new Set([...criteria, ...bullets('Agent behavior'), ...bullets('Out of scope')])].sort();
  return ['type: ' + inlineValue(head, 'type'), 'size: ' + inlineValue(head, 'size'), ...facts].join('\n');
}

/** `gate_facts_sha256`; `sections_sha256` = its name in a blueprint written before the gate facts. */
const FACTS_BINDS = ['gate_facts_sha256', 'sections_sha256'];

/** @param {Gate|undefined} gate @param {string} root @returns {string|null} the state an approval is tied to now (`binds`) */
export function computeBound(gate, root) {
  const binds = gate?.binds ?? {};
  if (binds.type === 'git_head') return gitHead(root);
  const text = typeof binds.file === 'string' ? read(root, binds.file) : null;
  if (text === null) return null;
  if (binds.type === 'file_sha256') return sha256(text);
  // The blueprint's `facts` list documents the binding, it is not read: the facts are fixed by F3.3.
  if (FACTS_BINDS.includes(/** @type {string} */ (binds.type))) return sha256(gateFacts(text));
  if (binds.type === 'product_facts_sha256') return sha256(productFacts(text));
  return null;
}

/** @param {Gate|undefined} gate @returns {string} what the gate's approval is bound to, for a message */
export function boundSubject(gate) {
  const binds = gate?.binds ?? {};
  return binds.type === 'git_head' ? 'the git commit' : show(binds.file);
}

/** F3.4: only the latest approval of a gate counts — an earlier one never revives it, also when the latest line has
 * no usable `bound`. @param {string} root @param {string} gate @returns {string|null} the `bound` of the last journal
 * approval of `gate`; null = no approval, or its `bound` is not a string */
function latestApprovalBound(root, gate) {
  const lines = journalLines(root)[0].filter((l) => (l.event === 'approval' || l.event === 'migrated') && l.gate === gate);
  const bound = lines.length ? lines[lines.length - 1].bound : null;
  return typeof bound === 'string' ? bound : null;
}

/** F4.6: the status-line mark of a hard gate. @param {Gate|undefined} spec @param {string} gate @param {string} root
 * @returns {'✓'|'!'|'·'} ✓ the latest approval holds · ! it is stale or cannot be checked · · no approval */
export function gateMark(spec, gate, root) {
  const latest = latestApprovalBound(root, gate);
  if (latest === null) return '·';
  return latest === computeBound(spec, root) ? '✓' : '!';
}

/** @param {Blueprint} bp @param {unknown} gate @param {string} root @returns {string|null} null when the latest
 * approval of `gate` is bound to the current content / commit, else why not */
function invalidApproval(bp, gate, root) {
  const gates = hardGates(bp);
  if (typeof gate !== 'string' || !gates.has(gate)) return 'unreadable condition: approval of unknown gate ' + JSON.stringify(gate ?? null);
  const spec = gates.get(gate);
  const latest = latestApprovalBound(root, gate);
  const approve = `to go on, check the change and type ${COMMAND_PREFIX}approve ${gate}`;
  if (latest === null) return `no approval of gate ${gate} (answer its question, or ${approve})`;
  const now = computeBound(spec, root);
  if (now === null) return `approval of gate ${gate} cannot be checked: ${boundSubject(spec)} is missing`;
  if (latest === now) return null;
  if (FACTS_BINDS.includes(/** @type {string} */ (spec?.binds?.type))) {
    return `approval of gate ${gate} is no longer valid: the gate facts of ${boundSubject(spec)}`
      + ' (runtime, storage, packages, components, external APIs, deploy target) changed since, or it was recorded'
      + ` before approvals were bound to them — ${approve}`;
  }
  if (spec?.binds?.type === 'product_facts_sha256') {
    return `approval of gate ${gate} is no longer valid: the requirements of ${boundSubject(spec)}`
      + ' (type, size, EARS / eval lines, agent behavior, out of scope) changed since, or it was recorded'
      + ` before approvals were bound to them — ${approve}`;
  }
  return `approval of gate ${gate} is no longer valid: ${boundSubject(spec)} changed since — ${approve}`;
}

// --- Guard: stage entry for typed commands and Skill calls (F2) ---

/** F2.6, also when the blueprint cannot be read: these never block. */
export const UNGUARDED = ['board', 'architecture', 'discovery', 'factory-upgrade', 'factory-remove'];
/** F1.6: the stage skills, fixed here because a broken blueprint cannot list them. */
const STAGE_SKILLS = [
  'factory-start', 'brief', 'tech-plan', 'tech-review', 'backlog', 'build', 'verify', 'deploy', 'operate', 'ticket',
];

/** F2.2; F2.9: the start stage scaffolds a project, so inside one (a block needs specs/README.md) it is never allowed now.
 * @param {Blueprint} bp @param {string} stageName @param {string[]} fails @param {string} root @returns {string} */
function blockMessage(bp, stageName, fails, root) {
  const allowed = Object.entries(bp.stages)
    .filter(([n, s]) => n !== bp.start && !failedConditions(s, root, bp).length).map(([n]) => n);
  return `${stageName} blocked: ${fails.join('; ')}. Allowed now: ${allowed.join(', ') || 'none'}`;
}

/** F1.6: without a readable blueprint every stage command is blocked, except F2.6.
 * @param {string} name @param {Error} error @returns {string|null} */
function brokenBlueprint(name, error) {
  if (!STAGE_SKILLS.includes(name)) return null;
  return `${name} blocked: blueprint error: ${error.message}. Allowed now: ${UNGUARDED.join(', ')}`;
}

/** @param {unknown} name @returns {string|null} a command / skill name without leading `/` and plugin `sf:`; not a string → null */
export const commandName = (name) => (typeof name === 'string' ? name.replace(/^\/+/, '').replace(/^sf:/, '') : null); // F9.6: `sf:` = the plugin

/** @param {HookEvent} event @returns {string|null} the block message for a typed command or a Skill call; null = it starts */
export function guardEvent(event) {
  const name = commandName(eventName(event));
  if (name === null || UNGUARDED.includes(name)) return null; // F2.6: whatever the blueprint says about them
  const root = eventProject(event);
  if (root === null) return null; // F2.5
  let bp;
  try {
    bp = projectBlueprint(root);
  } catch (e) {
    if (!(e instanceof BlueprintError)) throw e;
    return brokenBlueprint(name, e);
  }
  for (const [stageName, stage] of Object.entries(bp.stages)) {
    if (stage?.skill !== name) continue;
    if (!stage.guarded) return null; // F2.6
    const fails = failedConditions(stage, root, bp);
    return fails.length ? blockMessage(bp, stageName, fails, root) : null; // F2.3
  }
  return null; // not a stage command
}

// --- Approvals: the user's gate answer or typed `/approve <gate>` → a journal line (F3.1, F3.2, F3.6) ---

const GATE_HEADER = 'gate:';

/** @param {Blueprint} bp @param {unknown} gate @param {string} root @returns {string|null} F3.6: null when `gate` is an
 * open hard gate, else why nothing is recorded + the open gates */
function refusal(bp, gate, root) {
  const gates = hardGates(bp);
  let why;
  if (typeof gate !== 'string' || !gates.has(gate)) {
    why = 'unknown gate ' + JSON.stringify(gate ?? null);
  } else {
    const fails = failedConditions(gates.get(gate), root, bp);
    if (!fails.length) return null;
    why = `gate ${gate} is not open: ${fails.join('; ')}`;
  }
  const open = [...gates].filter(([, g]) => !failedConditions(g, root, bp).length).map(([n]) => n);
  return `approval not recorded: ${why}. Open gates: ${open.join(', ') || 'none'}`;
}

/** @param {Blueprint} bp @param {unknown} gate @param {string} root @returns {string} the message for the session;
 * appends one approval line, or records nothing */
function recordApproval(bp, gate, root) {
  const refused = refusal(bp, gate, root);
  if (refused) return refused;
  const spec = hardGates(bp).get(/** @type {string} */ (gate));
  const bound = computeBound(spec, root); // F3.3
  if (bound === null) return `approval not recorded: gate ${gate} cannot be bound — ${boundSubject(spec)} is missing`;
  const ts = utcNow();
  try {
    appendJournal(root, { ts, event: 'approval', stage: readStage(root), gate, bound });
  } catch (e) {
    if (typeof e?.errno !== 'number') throw e;
    return `approval not recorded: gate ${gate} — ${JOURNAL} cannot be written: ${e.message}`;
  }
  return `approval recorded: gate ${gate} at ${ts}`;
}

/** F3.2: the gates of the `gate:<name>` questions the user answered with the first option; each listed once.
 * Only the tool's response carries the user's selection; the input is written by the agent.
 * @param {HookEvent} event @returns {string[]} */
function approvedGates(event) {
  const questions = event.tool_input?.questions;
  const answers = event.tool_response?.answers;
  if (!Array.isArray(questions) || typeof answers !== 'object' || answers === null || Array.isArray(answers)) return [];
  const out = [];
  for (const q of questions) {
    if (typeof q?.header !== 'string' || !q.header.trim().startsWith(GATE_HEADER)) continue;
    const first = Array.isArray(q.options) ? q.options[0] : null;
    const label = first?.label;
    if (typeof label !== 'string' || typeof q.question !== 'string' || q.multiSelect) continue;
    const gate = q.header.trim().slice(GATE_HEADER.length).trim();
    if (answers[q.question] === label && !out.includes(gate)) out.push(gate);
  }
  return out;
}

/** @param {HookEvent} event @param {string} kind the hook event name @returns {[string|null, string|null]|null}
 * [block reason, session message] for an approval event; null = not an approval event */
export function approvalEvent(event, kind) {
  let gates;
  if (kind === 'PostToolUse') {
    gates = approvedGates(event);
    if (!gates.length) return null;
  } else if (commandName(eventName(event)) !== 'approve') {
    return null;
  }
  const root = eventProject(event);
  if (root === null) return null; // F2.5
  if (kind === 'PreToolUse') return ['approve blocked: only the user approves a gate, by typing /approve <gate>', null]; // F3.1
  let bp;
  try {
    bp = projectBlueprint(root);
  } catch (e) {
    if (!(e instanceof BlueprintError)) throw e;
    return [null, 'approval not recorded: blueprint error: ' + e.message];
  }
  if (kind === 'UserPromptExpansion') gates = [typeof event.command_args === 'string' ? event.command_args.trim() : event.command_args];
  return [null, gates.map((g) => recordApproval(bp, g, root)).join('\n')];
}

// --- Deploy command (F3.5): AGENTS.md `- Deploy:` run through Bash needs a valid deploy approval ---

/** @param {string} root @returns {string|null} the `- Deploy:` command of AGENTS.md (parsed like `Test` in
 * test-on-stop.sh); null = nothing to guard */
function deployCommand(root) {
  const m = /^- Deploy: *([^\n]*)$/m.exec(read(root, 'AGENTS.md') || '');
  let cmd = m ? m[1].trim() : '';
  const quoted = /^[^`]*`([^`]*)`/.exec(cmd);
  if (quoted) cmd = quoted[1].trim();
  return !cmd || ['TODO', 'none', '—'].some((p) => cmd.startsWith(p)) ? null : cmd;
}

/** @param {HookEvent} event a PreToolUse Bash event @returns {string|null} the block message when the command runs the
 * Deploy command without a valid deploy approval */
export function deployGuard(event) {
  if (typeof event.tool_input !== 'object' || event.tool_input === null || Array.isArray(event.tool_input)) {
    throw new TypeError('tool_input is not an object'); // F2.8: an internal failure
  }
  const command = event.tool_input.command;
  if (typeof command !== 'string') return null;
  const root = eventProject(event);
  if (root === null) return null; // F2.5
  const deploy = deployCommand(root);
  if (deploy === null || !command.trim().replace(/\s+/g, ' ').includes(deploy.trim().replace(/\s+/g, ' '))) return null;
  let bp;
  try {
    bp = projectBlueprint(root);
  } catch (e) {
    if (!(e instanceof BlueprintError)) throw e;
    return brokenBlueprint('deploy', e);
  }
  const bad = invalidApproval(bp, 'deploy', root);
  return bad && blockMessage(bp, 'deploy', [bad], root);
}

// --- Never without a person (F6.10): a Bash command that merges a pull request or force-pushes is denied ---
// The command text is split the way a shell does — quotes, `\` + line break, `;` `&` `|` `(` `)`, line breaks,
// `$( )` and backticks (also inside double quotes), `sh -c '…'` / `eval`, heredoc bodies dropped — and each simple
// command is checked by its own words, so text that only mentions the words (`echo "gh pr merge"`, a grep pattern,
// a commit message) passes. `gh pr merge --help` passes too: help prints usage and merges nothing.
// Known limits — a deliberate bypass is out of scope (PRODUCT → Out of scope): a wrapper script or Makefile target,
// a shell / git / gh alias or function, a command built from variables (`$CMD`, `git push $FLAGS`), another client
// (`curl` to the GitHub API, `hub`), a `+ref` push refspec or `push.*` setting kept in git config, a script fed to
// an interpreter other than sh / bash / zsh / dash / ksh. Stricter than needed, on purpose: any `gh api` call to a
// pulls `/merge` endpoint (also the read-only GET), `gh pr merge <n> --help`, `git push --mirror` (it forces).

const NEVER_MERGE = 'Bash blocked: the factory never merges a pull request (F6.10) — a person merges it';
const NEVER_FORCE = 'Bash blocked: the factory never force-pushes (F6.10) — push without force; rewriting a pushed branch is a person\'s call';

/** A heredoc: `<<[-]WORD` … the line `WORD`. Groups: quote, WORD, the rest of its first line. */
const HEREDOC_RE = /(?<!<)<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1([^\n]*)(?:\n[^\n]*)*?\n[ \t]*\2(?=\n|$)/g;
const SHELLS = ['sh', 'bash', 'zsh', 'dash', 'ksh'];
const SHELL_LINE_RE = new RegExp(`(^|[\\s;&|(/])(${SHELLS.join('|')})(\\s|$)`);
/** Words in front of a command that leave it the same command. */
const PREFIXES = ['command', 'builtin', 'exec', 'nohup', 'time', '!', '{', 'if', 'then', 'else', 'elif', 'while', 'until', 'do'];
/** Commands that run their arguments as a command, after options of their own: the first non-option word is that
 * command (`xargs grep -l git push -f` runs grep). See `runnerRule`. */
const RUNNERS = ['env', 'sudo', 'doas', 'xargs', 'timeout', 'nice', 'caffeinate'];
/** gh options that take the next word as their value: `-R` / `--hostname` anywhere, the `gh pr merge` ones because gh
 * accepts them in front of `pr` or `merge` too. */
const GH_VALUE_OPTS = ['-R', '--repo', '--hostname', '-A', '--author-email', '-b', '--body', '-F', '--body-file',
  '--match-head-commit', '-t', '--subject'];
/** git options before the subcommand that take the next word as their value. */
const GIT_VALUE_OPTS = ['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--exec-path'];
const PULLS_MERGE_RE = /(^|\/)pulls\/[^/\s]+\/merge(?![\w-])|mergePullRequest|enablePullRequestAutoMerge/;
const MAX_NESTING = 8;

/** @param {string} word @returns {string} the command name of a word: no folder, lower case */
const baseName = (word) => word.slice(word.lastIndexOf('/') + 1).toLowerCase();

/** @param {string} text @param {number} from index after `$(` @returns {number} index of its closing `)`, else the end */
function closingParen(text, from) {
  let depth = 1;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i;
  }
  return text.length;
}

/** @param {string} source a shell command line @returns {{ commands: string[][], nested: string[] }} the simple commands
 * as words (quotes removed), and the texts of command substitutions found inside double quotes */
function splitShell(source) {
  const text = source.replace(/\\\n/g, '').replace(HEREDOC_RE, (all, _q, _word, rest, offset) => {
    const head = source.replace(/\\\n/g, '').slice(0, offset);
    return SHELL_LINE_RE.test(head.slice(head.lastIndexOf('\n') + 1)) ? all : rest; // a shell reads its heredoc as commands
  });
  /** @type {string[][]} */
  const commands = [];
  /** @type {string[]} */
  const nested = [];
  /** @type {string[]} */
  let words = [];
  /** @type {string|null} */
  let word = null;
  const endWord = () => { if (word !== null) words.push(word); word = null; };
  const endCommand = () => { endWord(); if (words.length) commands.push(words); words = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      word = (word ?? '') + text.slice(i + 1, end < 0 ? text.length : end);
      i = end < 0 ? text.length : end;
    } else if (c === '"') {
      word = word ?? '';
      for (i++; i < text.length && text[i] !== '"'; i++) {
        if (text[i] === '\\' && i + 1 < text.length) {
          word += text[++i];
        } else if (text[i] === '$' && text[i + 1] === '(') {
          const end = closingParen(text, i + 2);
          nested.push(text.slice(i + 2, end));
          i = end;
        } else if (text[i] === '`') {
          const end = text.indexOf('`', i + 1);
          nested.push(text.slice(i + 1, end < 0 ? text.length : end));
          i = end < 0 ? text.length : end;
        } else {
          word += text[i];
        }
      }
    } else if (c === '\\') {
      if (i + 1 < text.length) word = (word ?? '') + text[++i];
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endWord();
    } else if ('\n;&|()`'.includes(c)) {
      endCommand();
    } else if (c === '#' && word === null) {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end - 1;
    } else {
      word = (word ?? '') + c;
    }
  }
  endCommand();
  return { commands, nested };
}

/** @param {string[]} args the words after `gh` @returns {string|null} */
function ghRule(args) {
  let i = 0;
  const positional = () => {
    while (i < args.length && args[i].startsWith('-')) i += GH_VALUE_OPTS.includes(args[i]) ? 2 : 1;
    return i < args.length ? args[i++] : null;
  };
  const group = positional();
  if (group === 'api') return args.some((a) => PULLS_MERGE_RE.test(a)) ? NEVER_MERGE : null;
  if (group !== 'pr' || positional() !== 'merge') return null;
  const rest = args.slice(i);
  return rest.length && rest.every((a) => a === '--help' || a === '-h') ? null : NEVER_MERGE;
}

/** @param {string[]} args the words after `git` @returns {string|null} */
function gitRule(args) {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) i += GIT_VALUE_OPTS.includes(args[i]) ? 2 : 1;
  if (args[i] !== 'push') return null;
  let options = true;
  for (const a of args.slice(i + 1)) {
    if (options && a === '--') {
      options = false;
    } else if (options && a.startsWith('--')) {
      if (/^--for/.test(a) || a === '--mirror') return NEVER_FORCE; // --force, --force-with-lease[=…], --force-if-includes
    } else if (options && a.startsWith('-')) {
      const flags = a.slice(1);
      const f = flags.indexOf('f');
      const o = flags.indexOf('o'); // `-o<value>`: what follows is a push option, never a flag
      if (f >= 0 && (o < 0 || f < o)) return NEVER_FORCE;
    } else if (a.length > 1 && a.startsWith('+')) {
      return NEVER_FORCE; // `+<ref>`: a forced refspec
    }
  }
  return null;
}

/** The command a runner runs = its first non-option word; `X=1` (env) and a number (`timeout 5`, `nice -n 5`) are
 * never it. The word after an option may be that option's value (`sudo -u bob gh …`) or the command (`env -i git …`):
 * it is checked as the command, and when it breaks no rule, skipped as a value — stricter than needed after an option
 * that takes none (`xargs -0 echo git push -f`), so that a real merge or force push never passes.
 * @param {string[]} words the runner and its arguments @param {number} depth @returns {string|null} */
function runnerRule(words, depth) {
  let afterOption = false;
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (w.startsWith('-')) {
      afterOption = !w.includes('=');
    } else if (!/^\d|^[A-Za-z_]\w*\+?=/.test(w)) {
      const reason = commandRule(words.slice(i), depth);
      if (reason || !afterOption) return reason;
      afterOption = false;
    }
  }
  return null;
}

/** @param {string[]} words one simple command @param {number} depth @returns {string|null} */
function commandRule(words, depth) {
  let rest = words.filter((w) => !/^\d*[<>]/.test(w)); // redirections
  while (rest.length && (/^[A-Za-z_]\w*\+?=/.test(rest[0]) || PREFIXES.includes(rest[0]))) rest = rest.slice(1);
  if (!rest.length) return null;
  const name = baseName(rest[0]);
  if (RUNNERS.includes(name)) return runnerRule(rest, depth);
  if (name === 'gh') return ghRule(rest.slice(1));
  if (name === 'git') return gitRule(rest.slice(1));
  if (name === 'eval') return shellRule(rest.slice(1).join(' '), depth + 1);
  if (SHELLS.includes(name)) {
    const at = rest.findIndex((w, i) => i > 0 && /^-[A-Za-z]*c$/.test(w));
    return at < 0 || at + 1 >= rest.length ? null : shellRule(rest[at + 1], depth + 1);
  }
  return null;
}

/** @param {string} text a shell command line @param {number} depth @returns {string|null} the first rule it breaks */
function shellRule(text, depth) {
  if (depth > MAX_NESTING) return null;
  const { commands, nested } = splitShell(text);
  for (const words of commands) {
    const reason = commandRule(words, depth);
    if (reason) return reason;
  }
  for (const inner of nested) {
    const reason = shellRule(inner, depth + 1);
    if (reason) return reason;
  }
  return null;
}

/** @param {HookEvent} event a PreToolUse Bash event @returns {string|null} the block message when the command merges a
 * pull request or force-pushes */
export function personOnlyGuard(event) {
  if (typeof event.tool_input !== 'object' || event.tool_input === null || Array.isArray(event.tool_input)) {
    throw new TypeError('tool_input is not an object'); // F2.8: an internal failure
  }
  const command = event.tool_input.command;
  if (typeof command !== 'string') return null;
  if (eventProject(event) === null) return null; // F2.5
  return shellRule(command, 0);
}
