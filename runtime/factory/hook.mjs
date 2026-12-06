// @ts-check
// `factory.mjs hook [guard | bash | note]`: one Claude Code hook event on stdin → allow / block / message.
import fs from 'node:fs';
import { JsonError, parseJson, decodeStrict, streams, print, eprint } from './io.mjs';
import { findProject, eventProject } from './project.mjs';
import { journalEvent, journalReason, sleep } from './journal.mjs';
import { UNGUARDED, commandName, guardEvent, approvalEvent, deployGuard, personOnlyGuard } from './rules.mjs';
import { meterTokens } from './meter.mjs';
import { journalDeny, versionWarning } from './plugin.mjs';

/** @typedef {import('./project.mjs').HookEvent} HookEvent */
/** What the hook got before it failed. @typedef {{ raw: Buffer|null, event: HookEvent|null, root: string|null }} Seen */

/** How an entry is registered: `guard` (typed command, Skill call) fails closed; `bash` and `note` never block on a failure. */
export const HOOK_MODES = ['guard', 'bash', 'note'];

/** A raw-input guard event, recognized without parsing (an entry installed before modes). */
const GUARD_KIND_RE = /"hook_event_name"\s*:\s*"(UserPromptExpansion|PreToolUse)"/;
/** A command / skill name in raw input that cannot be parsed. */
const RAW_NAME_RE = /"(?:command_name|skill)"\s*:\s*"\/*([A-Za-z0-9_:.-]+)"/;

/** @returns {Buffer} all of stdin */
export function readStdin() {
  const chunks = [];
  const buf = Buffer.alloc(65536);
  for (;;) {
    let n;
    try {
      n = fs.readSync(0, buf, 0, buf.length, null);
    } catch (e) {
      if (e.code === 'EAGAIN') {
        sleep(5);
        continue;
      }
      if (e.code === 'EOF') break;
      throw e;
    }
    if (n === 0) break;
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(chunks);
}

/** @param {unknown} e @returns {string} `<ErrorName>: <message>` */
const errorText = (e) => (e instanceof Error ? `${e.name}: ${e.message}` : 'Error: ' + String(e));

/** @param {Seen} seen @returns {string|null} the command / skill name of a failed event: parsed, else from the raw input */
function failedName(seen) {
  if (seen.event) {
    const input = seen.event.tool_input;
    return commandName(typeof seen.event.command_name === 'string' ? seen.event.command_name : input?.skill);
  }
  const m = seen.raw ? RAW_NAME_RE.exec(seen.raw.toString('latin1')) : null;
  return m ? m[1] : null;
}

/** @returns {string|null} the project of the current folder; a failure → null */
function cwdProject() {
  try {
    return findProject(process.cwd());
  } catch {
    return null;
  }
}

/** F2.8: the exit code after unreadable input or an internal error, by mode. `note` → allow. `bash` (or a Bash call on
 * a `guard` entry) → allow, warn, one journal `error` line. `guard` → no project: allow (F2.5); an F2.6 name: allow;
 * else block (exit 2). @param {string} mode @param {Seen} seen @param {string} reason @returns {number} */
function hookFailure(mode, seen, reason) {
  if (mode === 'note') return 0;
  streams.out = ''; // nothing half-written reaches the session
  let root = seen.root;
  if (root === null) {
    try {
      root = seen.event ? eventProject(seen.event) : cwdProject();
    } catch {
      root = cwdProject();
    }
  }
  if (mode === 'bash' || seen.event?.tool_name === 'Bash') {
    if (root !== null) journalReason(root, 'error', reason);
    print(JSON.stringify({ systemMessage: reason + ' — this Bash call was not checked' }));
    return 0;
  }
  if (root === null) return 0; // F2.5
  const name = failedName(seen);
  if (name !== null && UNGUARDED.includes(name)) return 0; // F2.6
  eprint(reason);
  journalReason(root, 'block', reason); // F4.2
  return 2;
}

/** No mode (an entry installed before modes): fail closed — a guard event blocks, journaled (F4.2).
 * @param {string} reason @param {string|null} root @returns {number} */
function blockWithoutMode(reason, root) {
  eprint(reason);
  if (root !== null) journalReason(root, 'block', reason);
  return 2;
}

/** @param {string|null} mode @param {Seen} seen @returns {number} exit code; the output is printed */
function hook(mode, seen) {
  const raw = readStdin();
  seen.raw = raw;
  let event;
  try {
    event = parseJson(decodeStrict(raw));
    if ((mode === 'guard' || mode === 'bash')
      && (typeof event !== 'object' || event === null || Array.isArray(event))) throw new JsonError('not a JSON object');
  } catch (e) { // empty, BOM, truncated JSON, raw control character, invalid UTF-8, nested too deep
    if (!(e instanceof JsonError)) throw e;
    const reason = 'factory guard error: unreadable hook input: ' + e.message;
    if (mode !== null) return hookFailure(mode, seen, reason);
    return GUARD_KIND_RE.test(raw.toString('latin1')) ? blockWithoutMode(reason, cwdProject()) : 0;
  }
  if (typeof event !== 'object' || event === null || Array.isArray(event)) return 0;
  seen.event = event;
  const root = journalEvent(event); // before the guard, so block / approval lines follow the stage change
  seen.root = root;
  const kind = event.hook_event_name;
  if (root !== null && (kind === 'Stop' || kind === 'SubagentStop')) meterTokens(root, event); // F4.12, never throws
  const tool = event.tool_name;
  if (root !== null && kind === 'SessionStart') {
    const warning = versionWarning(event, root); // F9.7
    if (warning !== null) print(JSON.stringify({ systemMessage: warning }));
    return 0;
  }
  if (root !== null && kind === 'PreToolUse') {
    const denied = journalDeny(event, root); // F3.7: exit 2 blocks the tool call, the reason goes to the agent
    if (denied !== null) return blockWithoutMode(denied, root);
  }
  const typed = kind === 'UserPromptExpansion' && event.expansion_type === 'slash_command';
  // a Bash call whose `tool_input` is no object still reaches its rules: they throw, and the call is let through,
  // warned and journaled (F2.8) — never skipped without a word
  const agentCall = kind === 'PreToolUse' && (tool === 'Bash' || (tool === 'Skill'
    && typeof event.tool_input === 'object' && event.tool_input !== null && !Array.isArray(event.tool_input)));
  const answered = kind === 'PostToolUse' && tool === 'AskUserQuestion';
  if (!typed && !agentCall && !answered) return 0;
  let reason = null;
  let message = null;
  try {
    if (tool === 'Bash') {
      reason = personOnlyGuard(event) ?? deployGuard(event); // F6.10, F3.5
    } else {
      const result = approvalEvent(event, kind);
      if (result) [reason, message] = result;
      if (reason === null && message === null && kind !== 'PostToolUse') reason = guardEvent(event);
    }
  } catch (e) {
    reason = 'factory guard error: ' + errorText(e);
    return mode !== null ? hookFailure(mode, seen, reason) : blockWithoutMode(reason, root);
  }
  if (reason === null && message === null) return 0;
  if (reason !== null && root !== null) journalReason(root, 'block', reason);
  let out;
  if (reason === null) {
    out = { hookSpecificOutput: { hookEventName: kind, additionalContext: message } };
  } else if (kind === 'PreToolUse') {
    out = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
  } else {
    out = { decision: 'block', reason };
  }
  print(JSON.stringify(out));
  return 0;
}

/** `factory.mjs hook [guard | bash | note]`. The mode is how the entry is registered, never read from the input.
 * No mode = an entry installed before modes. @param {string[]} args @returns {number} exit code */
export function cmdHook(args) {
  const mode = args.length && HOOK_MODES.includes(args[0]) ? args[0] : null;
  /** @type {Seen} */
  const seen = { raw: null, event: null, root: null };
  let code;
  try {
    code = hook(mode, seen);
  } catch (e) {
    if (mode === null) throw e;
    code = hookFailure(mode, seen, 'factory guard error: ' + errorText(e));
  }
  return mode === 'note' && code === 2 ? 0 : code;
}
