// @ts-check
// Links to the project's repository and tickets: the status-line buttons (F4.10) and `factory.mjs repo [open]` (F4.11).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import childProcess from 'node:child_process';
import { print, eprint } from './io.mjs';
import { findProject, read, section } from './project.mjs';

/** @param {unknown} host @param {unknown} owner @param {unknown} name @returns {string|null} `https://<host>/<owner>/<name>` */
export function repoUrl(host, owner, name) {
  const ok = (/** @type {unknown} */ v) => typeof v === 'string' && /^[\w.-]+$/.test(v);
  return ok(host) && ok(owner) && ok(name) ? `https://${host}/${owner}/${name}` : null;
}

/** @param {string} remote a git remote URL: `git@host:o/n.git`, `ssh://git@host/o/n`, `https://host/o/n.git`
 * @returns {string|null} its web URL */
export function remoteWebUrl(remote) {
  const m = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)(?::\d+)?[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(remote.trim());
  return m ? repoUrl(m[1], m[2], m[3]) : null;
}

/** @param {string} root @returns {string|null} the value of `- Tickets:` in AGENTS.md → Stack & commands */
export function ticketsSetting(root) {
  const m = /^- Tickets:\s*(.+)$/m.exec(section(read(root, 'AGENTS.md') || '', 'Stack & commands').join('\n'));
  return m ? m[1].trim() : null;
}

/** F4.10: `Tickets: github …` → the repo's projects page; `Tickets: local` → specs/tickets.md, when it exists.
 * @param {string} root @param {string|null} repo the repo web URL @returns {string|null} */
export function ticketsUrl(root, repo) {
  const where = ticketsSetting(root);
  if (where === null) return null;
  if (/^github\b/.test(where)) return repo === null ? null : repo + '/projects';
  const file = path.join(root, 'specs', 'tickets.md');
  return /^local\b/.test(where) && fs.existsSync(file) ? pathToFileURL(file).href : null;
}

/** @returns {string[]} the command that opens a URL: $BROWSER, else the platform's own */
function opener() {
  if (process.env.BROWSER) return [process.env.BROWSER];
  if (process.platform === 'darwin') return ['open'];
  if (process.platform === 'win32') return ['cmd', '/c', 'start', '""'];
  return ['xdg-open'];
}

/** `factory.mjs repo [open]` (F4.11): print the `origin` web URL; `open` also opens it in the browser.
 * @param {string[]} args @returns {number} exit code */
export function cmdRepo(args) {
  if (args.length > 1 || (args.length === 1 && args[0] !== 'open')) {
    eprint('usage: factory.mjs repo [open]');
    return 1;
  }
  const root = findProject(process.cwd()) || process.cwd();
  const r = childProcess.spawnSync('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8', timeout: 10000 });
  if (r.error || r.status !== 0) {
    eprint(`repo error: no git remote \`origin\` in ${root} — add one: git remote add origin <url>`);
    return 1;
  }
  const url = remoteWebUrl(r.stdout);
  if (url === null) {
    eprint(`repo error: cannot make a web URL of the origin remote ${JSON.stringify(r.stdout.trim())}`);
    return 1;
  }
  print(url);
  if (args[0] !== 'open') return 0;
  const [cmd, ...pre] = opener();
  const o = childProcess.spawnSync(cmd, [...pre, url], { stdio: 'ignore', timeout: 10000 });
  if (o.error || o.status !== 0) {
    eprint(`repo error: could not open the browser (${cmd}) — open the URL above`);
    return 1;
  }
  return 0;
}
