// @ts-check
// Plugin-only hook rules: the journal edit deny (F3.7) and the plugin version check at session start (F9.7).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './project.mjs';

/** @typedef {import('./project.mjs').HookEvent} HookEvent */

export const JOURNAL_REL = 'specs/journal.jsonl';
/** The file-edit tools the deny covers (F3.7). */
export const FILE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
export const FACTORY_JSON = '.claude/factory.json';

/** F3.7: a file-edit tool call on the project's journal → the deny reason, else null.
 * @param {HookEvent} event @param {string} root @returns {string|null} */
export function journalDeny(event, root) {
  if (!FILE_TOOLS.includes(String(event.tool_name))) return null;
  const input = event.tool_input;
  const file = input && typeof input === 'object' ? input.file_path ?? input.notebook_path : undefined;
  if (typeof file !== 'string' || file === '') return null;
  const base = typeof event.cwd === 'string' && event.cwd ? event.cwd : root;
  if (path.resolve(base, file) !== path.join(root, JOURNAL_REL)) return null;
  return `${JOURNAL_REL} is append-only: only the factory hook writes it — ${event.tool_name} denied (F3.7)`;
}

/** @param {string} v @returns {number[]|null} [major, minor, patch] of `x.y.z` (a pre-release tag is ignored) */
const parseVersion = (v) => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
/** @param {number[]} a @param {number[]} b @returns {number} */
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** One comparator of a range → a test, or null when it is not one: `*`, `x.y.z`, `=`, `>`, `>=`, `<`, `<=`, `^`, `~`,
 * and x-ranges (`3.x`, `3.1.x`, `3`). @param {string} c @returns {((v: number[]) => boolean)|null} */
function comparator(c) {
  if (c === '*' || c === 'x') return () => true;
  const m = /^(\^|~|>=|<=|>|<|=)?v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(?:-[0-9A-Za-z.-]+)?$/.exec(c);
  if (!m) return null;
  const op = m[1] || '=';
  /** @param {string|undefined} s */
  const wild = (s) => s === undefined || s === 'x' || s === '*';
  const parts = [Number(m[2]), wild(m[3]) ? null : Number(m[3]), wild(m[4]) ? null : Number(m[4])];
  const low = parts.map((p) => p ?? 0);
  const fixed = parts.filter((p) => p !== null).length; // how many parts are given
  /** @param {number} n @returns {number[]} the first version past the given parts, bumped at part n */
  const bump = (n) => low.map((p, i) => (i < n ? p : i === n ? p + 1 : 0));
  /** @param {number[]} lo @param {number[]} hi @returns {(v: number[]) => boolean} */
  const range = (lo, hi) => (v) => cmp(v, lo) >= 0 && cmp(v, hi) < 0;
  if (op === '=') return fixed === 3 ? (v) => cmp(v, low) === 0 : range(low, bump(fixed - 1));
  if (op === '^') return range(low, bump(low[0] > 0 || fixed === 1 ? 0 : low[1] > 0 || fixed === 2 ? 1 : 2));
  if (op === '~') return range(low, bump(fixed === 1 ? 0 : 1));
  if (op === '>=') return (v) => cmp(v, low) >= 0;
  if (op === '<') return (v) => cmp(v, low) < 0;
  if (op === '>') return fixed === 3 ? (v) => cmp(v, low) > 0 : (v) => cmp(v, bump(fixed - 1)) >= 0;
  return fixed === 3 ? (v) => cmp(v, low) <= 0 : (v) => cmp(v, bump(fixed - 1)) < 0; // <=
}

/** Whether `version` satisfies the npm-style `range` (alternatives `||`, comparators joined by spaces).
 * @param {string} version @param {string} range @returns {boolean|null} null = the range cannot be read */
export function satisfies(version, range) {
  const v = parseVersion(version);
  if (v === null || typeof range !== 'string' || !range.trim()) return null;
  let any = false;
  for (const alt of range.split('||')) {
    const tests = alt.trim().replace(/(\^|~|>=|<=|>|<|=)\s+/g, '$1').split(/\s+/).map(comparator);
    if (tests.some((t) => t === null)) return null;
    if (tests.every((t) => /** @type {(v: number[]) => boolean} */ (t)(v))) any = true;
  }
  return any;
}

/** @returns {string|null} this plugin's version from `.claude-plugin/plugin.json`; none → null */
function pluginVersion() {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).version;
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}

/** F9.7: on SessionStart, the warning when the plugin version is outside the project's range — once per session
 * (a marker in the temp folder). No `.claude/factory.json` (a v2 or plain project) or no plugin version → null.
 * @param {HookEvent} event @param {string} root @returns {string|null} */
export function versionWarning(event, root) {
  const file = path.join(root, FACTORY_JSON);
  if (!fs.existsSync(file)) return null;
  const version = pluginVersion();
  if (version === null) return null;
  let range;
  let warning = null;
  try {
    range = JSON.parse(fs.readFileSync(file, 'utf8')).version;
  } catch (e) {
    warning = `factory: ${FACTORY_JSON} cannot be read (${e instanceof Error ? e.message : e}) — plugin sf ${version} not checked`;
  }
  if (warning === null) {
    const ok = satisfies(version, range);
    if (ok === true) return null;
    warning = range === undefined ? `factory: ${FACTORY_JSON} has no \`version\` — plugin sf ${version} not checked`
      : ok === null
      ? `factory: ${FACTORY_JSON} version ${JSON.stringify(range)} is not a semver range — plugin sf ${version} not checked`
      : `factory: plugin sf ${version} is outside ${FACTORY_JSON} version ${range} — update the plugin or the range`;
  }
  const sid = typeof event.session_id === 'string' && /^[A-Za-z0-9_-]+$/.test(event.session_id) ? event.session_id : null;
  if (sid !== null) {
    try {
      fs.writeFileSync(path.join(os.tmpdir(), `factory-version-${sid}`), '', { flag: 'wx' });
    } catch (e) {
      if (e && e.code === 'EEXIST') return null; // already warned in this session
    }
  }
  return warning;
}
