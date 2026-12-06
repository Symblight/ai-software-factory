// @ts-check
// specs/journal.jsonl: read, append, lock, and the README stage sync (F4.1–F4.3). The agent never edits it (F3.7).
import fs from 'node:fs';
import path from 'node:path';
import { JsonError, parseJson } from './io.mjs';
import { BlueprintError, projectBlueprint, read, readStage, gitHead, eventProject } from './project.mjs';

/** @param {number} ms blocks the process for `ms` (lock polling) */
export function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** @typedef {import('./project.mjs').Blueprint} Blueprint */
/** @typedef {Record<string, any>} JournalLine  one parsed line of the journal */

export const JOURNAL = 'specs/journal.jsonl';

/** @returns {string} the current UTC time as the journal writes it: `2026-12-04T10:00:00Z` */
export const utcNow = () => new Date().toISOString().slice(0, 19) + 'Z';

/** @param {string} root @returns {[JournalLine[], number]} the lines that are JSON objects, and how many were skipped */
export function journalLines(root) {
  const out = [];
  let skipped = 0;
  for (const raw of (read(root, JOURNAL) || '').split('\n')) {
    if (!raw.trim()) continue;
    let line = null;
    try {
      line = parseJson(raw);
    } catch (e) {
      if (!(e instanceof JsonError)) throw e;
    }
    if (typeof line === 'object' && line !== null && !Array.isArray(line)) out.push(line);
    else skipped++;
  }
  return [out, skipped];
}

/** Append one line; a file-system error is thrown. @param {string} root @param {JournalLine} line */
export function appendJournal(root, line) {
  fs.appendFileSync(path.join(root, JOURNAL), JSON.stringify(line) + '\n');
}

/** One `block` (F4.2) or `error` (F2.8) line with a reason; a failed write never changes the outcome.
 * @param {string} root @param {'block'|'error'} event @param {string} reason */
export function journalReason(root, event, reason) {
  try {
    appendJournal(root, { ts: utcNow(), event, stage: readStage(root), reason });
  } catch {
    // the hook's outcome stays as it is
  }
}

/** A README change old → now is a blueprint transition when some stage's `sets` entry writes `now` from `old`.
 * @param {Blueprint} bp @param {string} old @param {string} now @returns {boolean} */
function onBlueprint(bp, old, now) {
  return Object.values(bp.stages).some((stage) => Array.isArray(stage?.sets) && stage.sets.some(
    (e) => e?.stage === now && Array.isArray(e.from) && e.from.includes(old)));
}

/** The README stage the journal last recorded: `to` of its last stage change; null = none yet. The `stage` of a
 * block / approval line is not read: after a failed sync it would hide the change. @param {string} root @returns {string|null} */
function journalStage(root) {
  const [lines] = journalLines(root);
  for (let i = lines.length - 1; i >= 0; i--) if (typeof lines[i].to === 'string') return lines[i].to;
  return null;
}

// Node.js has no flock: the exclusive lock is a lock file beside the journal, created with O_EXCL.
const LOCK_POLL_MS = 20;
/** A lock file older than this was left by a killed process. */
const LOCK_STALE_MS = 30000;
/** Then go on without the lock. */
const LOCK_WAIT_MS = 30000;

/** Exclusive lock on the journal for read-then-append (parallel hook events); creates a missing journal.
 * @param {string} root @returns {string|null} the lock file, or null when it cannot be taken */
export function locked(root) {
  const journal = path.join(root, JOURNAL);
  try {
    fs.closeSync(fs.openSync(journal, 'a'));
  } catch {
    return null;
  }
  const lock = journal + '.lock';
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx'));
      return lock;
    } catch (e) {
      if (e.code !== 'EEXIST' || Date.now() > deadline) return null;
    }
    try {
      if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE_MS) {
        fs.unlinkSync(lock);
        continue;
      }
    } catch {
      continue; // released meanwhile
    }
    sleep(LOCK_POLL_MS);
  }
}

/** @param {string|null} lock */
export function unlock(lock) {
  if (lock === null) return;
  try {
    fs.unlinkSync(lock);
  } catch {
    // already gone
  }
}

/** Append one `transition` / `off-blueprint` line when the README stage differs from the journal's. @param {string} root */
function syncJournal(root) {
  const now = readStage(root);
  if (now === null) return;
  const lock = locked(root);
  try {
    const last = journalStage(root);
    if (last === now) return;
    /** @type {JournalLine} */
    const line = { ts: utcNow(), event: 'transition', from: last, to: now, sha: gitHead(root) };
    if (last !== null) { // the first line only starts the journal: nothing to compare with
      let onPlan = false;
      try {
        onPlan = onBlueprint(projectBlueprint(root), last, now);
      } catch (e) {
        if (!(e instanceof BlueprintError)) throw e;
        line.reason = 'blueprint error: ' + e.message;
      }
      if (!onPlan) line.event = 'off-blueprint'; // F4.3: marked, never blocked
    }
    appendJournal(root, line);
  } finally {
    unlock(lock);
  }
}

/** The event's project after the journal sync; the sync never blocks or fails an event (F4.3).
 * @param {import('./project.mjs').HookEvent} event @returns {string|null} */
export function journalEvent(event) {
  try {
    const root = eventProject(event);
    if (root !== null) syncJournal(root);
    return root;
  } catch {
    return null;
  }
}
