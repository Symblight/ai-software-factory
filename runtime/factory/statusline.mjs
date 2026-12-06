// @ts-check
// `factory.mjs statusline` (F4.6–F4.10): the Claude Code status line — one gruvbox-colored line from the status-line JSON
// on stdin and specs/. Read-only, no git except a `git_head` gate, no network; every part that cannot be read is left out.
import { parseJson, print } from './io.mjs';
import { projectBlueprint, findProject, readStage, readStatuses, read, section } from './project.mjs';
import { hardGates, gateMark } from './rules.mjs';
import { readStdin } from './hook.mjs';
import { repoUrl, ticketsUrl } from './links.mjs';

/** Gruvbox dark (https://github.com/morhetz/gruvbox), as 24-bit foreground colors. */
const GRUVBOX = {
  fg: [235, 219, 178], gray: [146, 131, 116], red: [251, 73, 52], green: [184, 187, 38], yellow: [250, 189, 47],
  blue: [131, 165, 152], purple: [211, 134, 155], aqua: [142, 192, 124], orange: [254, 128, 25],
};

/** F4.9: `text` in a gruvbox color; plain when NO_COLOR is set (https://no-color.org).
 * @param {keyof typeof GRUVBOX} color @param {string} text @param {boolean} [bold] @returns {string} */
function paint(color, text, bold = false) {
  if (process.env.NO_COLOR) return text;
  return `\x1b[${bold ? '1;' : ''}38;2;${GRUVBOX[color].join(';')}m${text}\x1b[0m`;
}

/** F4.10: an OSC 8 hyperlink — clickable in iTerm2, Kitty, WezTerm, Ghostty; plain text elsewhere.
 * @param {string} url @param {string} text @returns {string} */
const link = (url, text) => `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\`;

/** @param {() => string|null} part @returns {string|null} the part, or null when it throws (F4.8) */
function safe(part) {
  try { return part(); } catch (e) { return null; }
}

/** Board columns of tasks.md (the /board rules): `- [ ]` todo · `- [~]` wip · `- [x]` test, or ready once README
 * `verify.md` is `confirmed`; a struck-through `~~T<n>` task is hidden. @param {string} root @returns {string|null} */
function tasksPart(root) {
  const text = read(root, 'specs/tasks.md');
  if (text === null) return null;
  const counts = { todo: 0, wip: 0, test: 0, ready: 0 };
  /** @type {Record<string, keyof typeof GRUVBOX>} */
  const colors = { todo: 'fg', wip: 'blue', test: 'purple', ready: 'green' };
  const verified = readStatuses(root)['verify.md'] === 'confirmed';
  for (const m of text.matchAll(/^- \[([ x~])\] (.*)$/gmu)) {
    if (m[2].startsWith('~~')) continue;
    if (m[1] === ' ') counts.todo++;
    else if (m[1] === '~') counts.wip++;
    else if (verified) counts.ready++;
    else counts.test++;
  }
  return Object.entries(counts).filter(([, n]) => n).map(([k, n]) => paint(colors[k], `${n} ${k}`)).join(' ') || null;
}

/** @type {Record<string, keyof typeof GRUVBOX>} */
const MARK_COLORS = { '✓': 'green', '!': 'red', '·': 'gray' };

/** @param {string} root @returns {string|null} `gates product ✓ stack ! deploy ·` */
function gatesPart(root) {
  const gates = [...hardGates(projectBlueprint(root))].map(([name, spec]) => {
    const mark = gateMark(spec, name, root);
    return `${paint('fg', name)} ${paint(MARK_COLORS[mark], mark)}`;
  });
  return gates.length ? paint('gray', 'gates ') + gates.join(' ') : null;
}

/** F4.7 @param {string} root @returns {string|null} */
function operatePart(root) {
  const m = /Next operate:\s*(\d{4}-\d\d-\d\d)/.exec(section(read(root, 'specs/README.md') || '', 'Stage').join('\n'));
  return m && m[1] < new Date().toISOString().slice(0, 10) ? paint('red', 'operate due', true) : null;
}

/** `factory.mjs statusline`. Always exit 0: a non-zero exit blanks the status line. @returns {number} */
export function cmdStatusline() {
  /** @type {Record<string, any>} */
  let input = {};
  try {
    const parsed = parseJson(readStdin().toString('utf8'));
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) input = parsed;
  } catch (e) { /* no or bad stdin: the specs parts still show (F4.8) */ }
  const dir = [input.workspace?.project_dir, input.cwd].find((d) => typeof d === 'string') || process.cwd();
  const root = safe(() => findProject(dir));
  const model = input.model?.display_name;
  const ctx = input.context_window?.used_percentage;
  const stage = root !== null ? safe(() => readStage(root)) : null;
  const repo = input.workspace?.repo;
  const repoLink = repoUrl(repo?.host, repo?.owner, repo?.name);
  const ticketsLink = root !== null ? safe(() => ticketsUrl(root, repoLink)) : null;
  const pct = typeof ctx === 'number' && Number.isFinite(ctx) ? Math.round(ctx) : null;
  const parts = [
    paint('orange', 'Factory', true),
    typeof model === 'string' && model ? paint('gray', `[${model}]`) : null,
    stage ? paint('yellow', stage, true) : null,
    root !== null ? safe(() => tasksPart(root)) : null,
    root !== null ? safe(() => gatesPart(root)) : null,
    root !== null ? safe(() => operatePart(root)) : null,
    pct === null ? null : paint(pct >= 80 ? 'red' : pct >= 50 ? 'yellow' : 'aqua', `ctx ${pct}%`),
    repoLink === null ? null : link(repoLink, paint('aqua', '⎇ repo', true)),
    ticketsLink === null ? null : link(ticketsLink, paint('purple', '☰ tickets', true)),
  ];
  print(parts.filter((p) => p).join(paint('gray', ' · ')));
  return 0;
}
