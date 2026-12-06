// @ts-check
// `factory migrate-plugin` (F11): a v2 project (a copy of the factory under .claude/) moves to the plugin `sf`.
// Plugin missing → nothing changes, the install commands are printed (F11.1). Else: the v2 uninstall deletes the
// unchanged manifest files and the factory hook entries and keeps what changed (F11.2, F8.3–F8.6); specs, the journal and
// the own Stack & commands stay, blueprint.json only when it differs from the plugin's (F11.3); then the F10.2 files and
// settings, and doctor (F11.4).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { print, eprint, parseJson, JsonError } from './io.mjs';
import { ROOT, BLUEPRINT, findProject } from './project.mjs';
import { AGENTS, JOURNAL_DENY, MANIFEST, SETTINGS, agentsRules } from './commands.mjs';
import { cmdUninstall } from './remove.mjs';
import { MARKETPLACE, PLUGIN_ID, STATUS_LINE, cmdInit, marketplaceSource, pluginRules } from './init.mjs';
import { cmdDoctor } from './doctor.mjs';
import { FACTORY_JSON } from './plugin.mjs';

/** A v2 status line: it runs the project's own copy of the runtime. */
const V2_STATUS = /factory\.mjs["']?\s+statusline/;

/** @returns {boolean} `claude plugin list` names `sf@spec-factory`; no `claude` → false */
function pluginInstalled() {
  const r = spawnSync('claude', ['plugin', 'list'], { encoding: 'utf8', timeout: 30000 });
  return r.status === 0 && new RegExp(`(^|\\s)${PLUGIN_ID.replace('.', '\\.')}(\\s|$)`, 'm').test(r.stdout);
}

/** @param {string} root @returns {string|null} why the settings cannot be merged; null = they can (or there are none) */
function settingsProblem(root) {
  const file = path.join(root, SETTINGS);
  if (!fs.existsSync(file)) return null;
  try {
    const s = parseJson(fs.readFileSync(file, 'utf8'));
    return typeof s === 'object' && s !== null && !Array.isArray(s) ? null : 'the top level is not an object';
  } catch (e) {
    if (e instanceof JsonError) return e.message;
    throw e;
  }
}

/** Add what F10.2 writes to existing settings: marketplace, enabled plugin, journal deny, status line (a v2 one is
 * rewritten). @param {string} root @returns {string[]} what changed */
function mergeSettings(root) {
  const file = path.join(root, SETTINGS);
  if (!fs.existsSync(file)) return []; // init writes the whole file
  const s = parseJson(fs.readFileSync(file, 'utf8'));
  const changes = [];
  /** @param {string} key @returns {Record<string, any>} */
  const obj = (key) => (typeof s[key] === 'object' && s[key] !== null && !Array.isArray(s[key]) ? s[key] : (s[key] = {}));
  if (!obj('extraKnownMarketplaces')[MARKETPLACE]) {
    s.extraKnownMarketplaces[MARKETPLACE] = { source: marketplaceSource() };
    changes.push('marketplace ' + MARKETPLACE);
  }
  if (obj('enabledPlugins')[PLUGIN_ID] !== true) {
    s.enabledPlugins[PLUGIN_ID] = true;
    changes.push('enabled ' + PLUGIN_ID);
  }
  const perms = obj('permissions');
  if (!Array.isArray(perms.deny)) perms.deny = [];
  if (!perms.deny.includes(JOURNAL_DENY)) {
    perms.deny.push(JOURNAL_DENY);
    changes.push('deny ' + JOURNAL_DENY);
  }
  if (!s.statusLine || (typeof s.statusLine.command === 'string' && V2_STATUS.test(s.statusLine.command))) {
    s.statusLine = { ...STATUS_LINE };
    changes.push('status line `factory statusline`');
  }
  if (changes.length) {
    fs.writeFileSync(file + '.tmp', JSON.stringify(s, null, 2) + '\n');
    fs.renameSync(file + '.tmp', file);
  }
  return changes;
}

/** After the uninstall left AGENTS.md as a title + `## Stack & commands`: the plugin's rules come back above it.
 * @param {string} root */
function restoreRules(root) {
  const file = path.join(root, AGENTS);
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  if (agentsRules(text).trim() !== `# ${AGENTS}`) return; // changed rules: kept as they are (listed by the uninstall)
  const at = text.indexOf('## Stack & commands');
  if (at < 0) return;
  fs.writeFileSync(file, pluginRules() + '\n\n' + text.slice(at).trimEnd() + '\n');
  print(`${AGENTS}: the plugin's rules + the project's \`## Stack & commands\``);
}

/** `factory migrate-plugin`. @param {string[]} args @returns {number} exit code */
export function cmdMigratePlugin(args) {
  if (args.length) {
    eprint('usage: factory migrate-plugin');
    return 1;
  }
  const root = findProject(process.cwd());
  if (root === null) {
    eprint('migrate-plugin error: no specs/README.md at or above ' + process.cwd());
    return 1;
  }
  if (!pluginInstalled()) {
    const src = marketplaceSource();
    print('Install the plugin first, then run `factory migrate-plugin` again:');
    print(`  claude plugin marketplace add ${src.repo || src.url || src.path}`);
    print(`  claude plugin install ${PLUGIN_ID} --scope project`);
    eprint(`migrate-plugin error: plugin ${PLUGIN_ID} is not installed (\`claude plugin list\`) — nothing changed`);
    return 1;
  }
  const bad = settingsProblem(root);
  if (bad !== null) {
    eprint(`${SETTINGS}:0: not valid JSON (${bad}) — nothing changed; fix it, then run migrate-plugin again`);
    return 1;
  }
  const cwd = process.cwd();
  process.chdir(root);
  try {
    if (fs.existsSync(path.join(root, MANIFEST))) {
      const code = cmdUninstall(['--yes']); // F11.2: unchanged files, hook entries, v2 skills; changed ones listed
      if (code !== 0) return code;
    } else {
      print(`${MANIFEST}: none — no v2 file deleted; doctor lists the v2 files, hook entries and skills left — remove them by hand`);
    }
    restoreRules(root);
    const own = path.join(root, BLUEPRINT);
    if (fs.existsSync(own)) { // F11.3
      if (fs.readFileSync(own).equals(fs.readFileSync(path.join(ROOT, BLUEPRINT)))) {
        fs.unlinkSync(own);
        print(`${BLUEPRINT}: deleted — the same as the plugin's`);
      } else {
        print(`${BLUEPRINT}: kept — differs from the plugin's; the project uses it`);
      }
    }
    const changes = mergeSettings(root);
    if (changes.length) print(`${SETTINGS}: added ${changes.join(', ')}`);
    // F11.4: factory.json + settings; AGENTS.md / CLAUDE.md only if the uninstall took them; never a specs/ file (F11.3)
    cmdInit([root], ['AGENTS.md', 'CLAUDE.md', FACTORY_JSON, SETTINGS]);
    print('');
    return cmdDoctor([]);
  } finally {
    process.chdir(cwd);
  }
}
