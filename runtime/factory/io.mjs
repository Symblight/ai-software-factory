// @ts-check
// Process and file I/O: the strict JSON reader, strict file reading, stdout / stderr collected and written once.
import fs from 'node:fs';

/** Not valid JSON (syntax, a BOM, nesting too deep, a non-finite number, invalid UTF-8). */
export class JsonError extends Error {
  /** @param {string} message */
  constructor(message) { super(message); this.name = 'JsonError'; }
}

/** Deeper nesting is not valid JSON: it could not be written back safely. */
const MAX_DEPTH = 500;

/** @param {string} text @param {number} pos @returns {string} `line L column C (char pos)` */
function where(text, pos) {
  const before = text.slice(0, pos);
  const line = before.split('\n').length;
  return `line ${line} column ${pos - before.lastIndexOf('\n')} (char ${pos})`;
}

/** @param {string} text @returns {number} index of the bracket past MAX_DEPTH, or -1 */
function tooDeepAt(text) {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') {
      if (++depth > MAX_DEPTH) return i;
    } else if (c === '}' || c === ']') depth--;
  }
  return -1;
}

/** @param {unknown} v @returns {boolean} every number in `v` is finite */
function finite(v) {
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(finite);
  return typeof v === 'object' && v !== null ? Object.values(v).every(finite) : true;
}

/** Where `JSON.parse` failed when its message names no position: the shortest failing prefix that is
 * not just cut short. @param {string} text @returns {number} */
function errorPosition(text) {
  /** @param {number} k @returns {boolean} */
  const failsAt = (k) => {
    try {
      JSON.parse(text.slice(0, k));
      return false;
    } catch (e) {
      const at = /at position (\d+)/.exec(e.message);
      return at ? Number(at[1]) < k : !/end of JSON input/.test(e.message); // at the end = only cut short
    }
  };
  let lo = 1;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (failsAt(mid)) hi = mid;
    else lo = mid + 1;
  }
  return Math.max(0, lo - 1);
}

/** The one JSON reader: `JSON.parse` plus the rules above; any failure → JsonError naming the location.
 * @param {string} text @returns {any} */
export function parseJson(text) {
  if (text.startsWith('﻿')) throw new JsonError('unexpected UTF-8 BOM: ' + where(text, 0));
  const deep = tooDeepAt(text);
  if (deep >= 0) throw new JsonError(`nested deeper than ${MAX_DEPTH} levels: ${where(text, deep)}`);
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    const m = /at position (\d+)/.exec(e.message);
    const what = e.message.replace(/,? (?:in|after) JSON at position \d+.*$/s, '').replace(/, ".*" is not valid JSON$/s, '');
    const pos = m ? Number(m[1]) : /end of JSON input/.test(e.message) ? text.length : errorPosition(text);
    throw new JsonError(what + ': ' + where(text, pos));
  }
  if (!finite(value)) throw new JsonError('number out of range (not finite): ' + where(text, 0));
  return value;
}

/** @param {Buffer} buf @returns {string} UTF-8 text; invalid UTF-8 → JsonError (a BOM is kept) */
export function decodeStrict(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
  } catch {
    throw new JsonError('invalid UTF-8');
  }
}

/** @param {string} file @returns {string} the file's text, `\r\n` and `\r` as `\n`; fs errors and invalid UTF-8
 * (JsonError) are thrown */
export const readStrict = (file) => decodeStrict(fs.readFileSync(file)).replace(/\r\n?/g, '\n');

/** Output collected and written once at the end (stdout / stderr may be pipes). */
export const streams = { out: '', err: '' };
/** @param {string} s */
export const print = (s) => { streams.out += s + '\n'; };
/** @param {string} s */
export const eprint = (s) => { streams.err += s + '\n'; };
