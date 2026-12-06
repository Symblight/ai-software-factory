// @ts-check
// `factory init [<folder>]` (F10.2, F5.1): a project skeleton that runs on the plugin — specs/README.md, IDEA.md,
// AGENTS.md, CLAUDE.md, .claude/factory.json, the project settings and the first journal line. Never overwrites.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { print, eprint } from './io.mjs';
import { ROOT, gitHead } from './project.mjs';
import { JOURNAL, utcNow } from './journal.mjs';
import { JOURNAL_DENY, SETTINGS, agentsRules } from './commands.mjs';
import { FACTORY_JSON } from './plugin.mjs';

export const MARKETPLACE = 'spec-factory';
export const PLUGIN = 'sf';
export const PLUGIN_ID = `${PLUGIN}@${MARKETPLACE}`;
export const STATUS_LINE = { type: 'command', command: 'factory statusline' }; // F4.6: a plugin ships no statusLine

/** @param {string} rel @returns {string} a file of the plugin's `templates/` */
const template = (rel) => fs.readFileSync(path.join(ROOT, 'templates', rel), 'utf8');

/** @returns {string} this plugin's version (`.claude-plugin/plugin.json`) */
const pluginVersion = () => JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).version;

/** The marketplace source a project records: the plugin repo's `origin` (GitHub → `github`, else `git`); a plugin
 * folder without one → `directory`. @returns {Record<string, string>} */
export function marketplaceSource() {
  const r = spawnSync('git', ['-C', ROOT, 'remote', 'get-url', 'origin'], { encoding: 'utf8' });
  const url = r.status === 0 ? r.stdout.trim() : '';
  const gh = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url);
  if (gh) return { source: 'github', repo: gh[1] };
  if (url) return { source: 'git', url };
  return { source: 'directory', path: ROOT };
}

/** @param {string} name the project folder's name @returns {[string, string][]} every file init writes, in order */
/** @returns {string} the plugin's AGENTS.md without `## Stack & commands`: title, pipeline, rules */
export const pluginRules = () => agentsRules(fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8')).trimEnd();

function skeleton(name) {
  const rules = pluginRules();
  const settings = {
    extraKnownMarketplaces: { [MARKETPLACE]: { source: marketplaceSource() } },
    enabledPlugins: { [PLUGIN_ID]: true },
    permissions: { deny: [JOURNAL_DENY] },
    statusLine: STATUS_LINE,
  };
  return [
    ['specs/README.md', template('specs-README.md').replace(/^# <Project name>$/m, '# ' + name)],
    ['specs/IDEA.md', template('IDEA.md')],
    ['AGENTS.md', rules + '\n\n' + template('AGENTS-stack.md')],
    ['CLAUDE.md', '@AGENTS.md\n'],
    [FACTORY_JSON, JSON.stringify({ plugin: PLUGIN, version: '^' + pluginVersion() }, null, 2) + '\n'],
    [SETTINGS, JSON.stringify(settings, null, 2) + '\n'],
  ];
}

/** `factory init [<folder>]`. `only` (migrate-plugin, F11.3): write just these files — never a specs/ file or the journal
 * of a project that already has its history. @param {string[]} args @param {string[]|null} [only] @returns {number} exit code */
export function cmdInit(args, only = null) {
  if (args.length > 1) {
    eprint('init error: one folder at most, got ' + args.length);
    return 1;
  }
  const dir = path.resolve(args[0] ?? process.cwd());
  if (fs.existsSync(dir) && !fs.statSync(dir).isDirectory()) {
    eprint(`init error: ${dir}: not a folder — nothing written`);
    return 1;
  }
  const files = skeleton(path.basename(dir)); // reads every template first: a missing one fails before a write
  const line = { ts: utcNow(), event: 'transition', from: null, to: 'idea', sha: gitHead(dir) };
  files.push([JOURNAL, JSON.stringify(line) + '\n']); // the first journal line → idea; an existing journal is kept
  if (only !== null) files.splice(0, files.length, ...files.filter(([rel]) => only.includes(rel)));
  /** @type {string[]} files this run created — removed again when a later write fails (F10.5: an error writes nothing) */
  const made = [];
  const lines = [];
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (const [rel, text] of files) {
      const file = path.join(dir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      try {
        fs.writeFileSync(file, text, { flag: 'wx' });
        made.push(file);
        lines.push(rel + ': written');
      } catch (e) {
        if (!e || e.code !== 'EEXIST') throw e;
        const hint = ' — add by hand what it lacks: extraKnownMarketplaces, enabledPlugins, the journal deny, statusLine';
        lines.push(rel + ': kept (exists)' + (rel === SETTINGS ? hint : ''));
      }
    }
  } catch (e) {
    for (const file of made) fs.rmSync(file, { force: true });
    eprint(`init error: ${dir}: ${e instanceof Error ? e.message : e} — nothing written`);
    return 1;
  }
  for (const l of lines) print(l);
  return 0;
}
