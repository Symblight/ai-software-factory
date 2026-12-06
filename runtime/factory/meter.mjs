// @ts-check
// Token metering (F4.12, F4.13): on Stop / SubagentStop, the usage of a session transcript since its last metered point
// → one `tokens` journal line. The metered point is the journal itself: the last `tokens` line of the same transcript
// carries its byte `offset` and the `last` message id, so no state file exists and a message split over two Stops
// (one transcript row per content block, the usage repeated) counts once. Never blocks, never fails the event.
import fs from 'node:fs';
import path from 'node:path';
import { journalLines, appendJournal, utcNow, locked, unlock } from './journal.mjs';
import { readStage, projectBlueprint } from './project.mjs';

/** @typedef {import('./project.mjs').HookEvent} HookEvent */

/** Bytes read per Stop at most: a longer backlog is metered over the next Stops. */
const MAX_CHUNK = 64 * 1024 * 1024;
const USAGE_KEYS = /** @type {const} */ (['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens']);
const COMMAND_RE = /<command-name>\/?([A-Za-z0-9_:.-]+)<\/command-name>/g;

/** @param {HookEvent} event @returns {string|null} the transcript a Stop / SubagentStop names: the subagent's own first */
function transcriptOf(event) {
  if (event.hook_event_name === 'SubagentStop' && typeof event.agent_transcript_path === 'string') return event.agent_transcript_path;
  if (event.hook_event_name === 'Stop' || event.hook_event_name === 'SubagentStop') {
    return typeof event.transcript_path === 'string' ? event.transcript_path : null;
  }
  return null;
}

/** @param {string} root @param {string} src @returns {[number, string|null]} the last metered [offset, message id] of `src` */
function meteredPoint(root, src) {
  const [lines] = journalLines(root);
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.event === 'tokens' && l.src === src && typeof l.offset === 'number' && l.offset >= 0) {
      return [l.offset, typeof l.last === 'string' ? l.last : null];
    }
  }
  return [0, null];
}

/** @param {string} file @param {number} from @returns {Buffer|null} the bytes after `from` up to the last complete line */
function newLines(file, from) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    if (!fs.fstatSync(fd).isFile() || size <= from) return null;
    const buf = Buffer.alloc(Math.min(size - from, MAX_CHUNK));
    const n = fs.readSync(fd, buf, 0, buf.length, from);
    const end = buf.lastIndexOf(0x0a, n - 1);
    return end < 0 ? null : buf.subarray(0, end + 1);
  } catch {
    return null; // missing, a folder, unreadable (F4.13)
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** @param {unknown} v @returns {number} a usage count; anything else counts 0 */
const count = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

/** Sum the usage of the assistant messages in `chunk`, each message id once; `skip` = the id metered last time.
 * @param {string} chunk @param {string|null} skip @param {Set<string>} stages
 * @returns {{ sums: number[], last: string|null, skill: string|null, any: boolean }} */
function sumUsage(chunk, skip, stages) {
  const sums = [0, 0, 0, 0];
  const seen = new Set(skip ? [skip] : []);
  let last = skip;
  let skill = null;
  let any = false;
  for (const raw of chunk.split('\n')) {
    if (!raw.trim()) continue;
    let row;
    try {
      row = JSON.parse(raw);
    } catch {
      continue;
    }
    for (const m of raw.matchAll(COMMAND_RE)) if (stages.has(m[1])) skill = m[1];
    const msg = row?.message;
    const content = Array.isArray(msg?.content) ? msg.content : [];
    for (const c of content) {
      if (c?.type === 'tool_use' && c.name === 'Skill' && stages.has(c.input?.skill)) skill = c.input.skill;
    }
    const usage = msg?.usage;
    if (row?.type !== 'assistant' || typeof usage !== 'object' || usage === null || Array.isArray(usage)) continue;
    const id = typeof msg.id === 'string' ? msg.id : null;
    if (id !== null && seen.has(id)) continue;
    if (id !== null) seen.add(id);
    USAGE_KEYS.forEach((k, i) => { sums[i] += count(usage[k]); });
    last = id ?? last;
    any = true;
  }
  return { sums, last, skill, any };
}

/** F4.12: one `tokens` line for the new part of the event's transcript; F4.13: nothing on any failure.
 * @param {string} root the event's project @param {HookEvent} event */
export function meterTokens(root, event) {
  try {
    const file = transcriptOf(event);
    if (file === null) return;
    const src = path.basename(file);
    let stages;
    try {
      stages = new Set(Object.keys(projectBlueprint(root).stages));
    } catch {
      stages = new Set();
    }
    const lock = locked(root);
    try {
      const [offset, skip] = meteredPoint(root, src);
      const chunk = newLines(file, offset);
      if (chunk === null) return;
      const { sums, last, skill, any } = sumUsage(chunk.toString('utf8'), skip, stages);
      if (!any) return;
      const [input, cw, cr, out] = sums;
      appendJournal(root, { ts: utcNow(), event: 'tokens', stage: readStage(root), skill, in: input, cw, cr, out, src,
        offset: offset + chunk.length, last });
    } finally {
      unlock(lock);
    }
  } catch {
    // F4.13: metering never changes the event's outcome
  }
}
