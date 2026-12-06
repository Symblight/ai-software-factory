// @ts-check
// `factory.mjs uninstall [--yes]` (F8.3–F8.7): delete the factory files a project holds unchanged, by the manifest.
// `--yes` deletes this runtime too: every module is loaded before the first delete, nothing is imported afterwards.
import fs from 'node:fs';
import path from 'node:path';
import { JsonError, parseJson, readStrict, print, eprint } from './io.mjs';
import { findProject } from './project.mjs';
import {
  MANIFEST, SETTINGS, AGENTS, FACTORY_COMMANDS, JOURNAL_DENY, JOURNAL_DENY_OLD, OWNED_FILES, OWNED_DIRS,
  sha256, fileBytes, agentsRules,
} from './commands.mjs';

const STACK = '## Stack & commands';

/** @param {string} root @returns {{files: Record<string, string>, agents_rules: string|null}|string} the manifest, or why
 * it cannot be used */
function readManifest(root) {
  const file = path.join(root, MANIFEST);
  if (fileBytes(file) === null) return `no ${MANIFEST} in ${root}`;
  let m;
  try {
    m = parseJson(readStrict(file));
  } catch (e) {
    if (!(e instanceof JsonError || typeof e?.errno === 'number')) throw e;
    return `${file}: ${e.message}`;
  }
  const ok = m?.version === 1 && typeof m.files === 'object' && m.files !== null && !Array.isArray(m.files)
    && Object.values(m.files).every((v) => typeof v === 'string')
    && (m.agents_rules === null || typeof m.agents_rules === 'string');
  return ok ? m : `${file}: not a version 1 manifest (version, files {path: sha256}, agents_rules)`;
}

/** @param {string} rel @returns {boolean} a `/`-separated path below the root, at a place the factory owns; a NUL byte
 * makes it no path at all */
const ownedPath = (rel) => !path.isAbsolute(rel) && !rel.includes('\\') && !rel.includes('\0')
  && rel.split('/').every((part) => part && part !== '.' && part !== '..')
  && (OWNED_FILES.includes(rel) || OWNED_DIRS.some((dir) => rel.startsWith(dir + '/')));

/** What `uninstall` does with one manifest path. `refused`: not a factory path, or it resolves outside the project
 * (`..`, absolute, a link) — never deleted. `changed`: its sha256 differs, or it is no longer a regular file (a link
 * that stays inside the project, or leads nowhere, included).
 * @param {string} root @param {string} realRoot @param {string} rel @param {string} hash
 * @returns {'delete'|'changed'|'missing'|'refused'} */
function classify(root, realRoot, rel, hash) {
  if (!ownedPath(rel)) return 'refused';
  const file = path.join(root, rel);
  try {
    const folder = fs.realpathSync(path.dirname(file));
    if (folder !== realRoot && !folder.startsWith(realRoot + path.sep)) return 'refused';
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) {
      let target;
      try {
        target = fs.realpathSync(file);
      } catch (e) {
        if (typeof e?.errno !== 'number') throw e;
        return 'changed';
      }
      return target.startsWith(realRoot + path.sep) ? 'changed' : 'refused';
    }
    if (!stat.isFile()) return 'changed';
    return sha256(fs.readFileSync(file)) === hash ? 'delete' : 'changed';
  } catch (e) {
    if (typeof e?.errno !== 'number') throw e;
    return /** @type {any} */ (e).code === 'ENOENT' || /** @type {any} */ (e).code === 'ENOTDIR' ? 'missing' : 'changed';
  }
}

/** A path below the hooks folder inside a hook command: `"$CLAUDE_PROJECT_DIR"/.claude/hooks/test-on-stop.sh` → the
 * manifest path `.claude/hooks/test-on-stop.sh`. */
const HOOK_FILE_RE = /\.claude\/hooks\/[^\s"'`;|&()<>]+/g;

/** Remove what `install` adds, in place: the factory hook entries (every mode, and the old form without one) and the
 * journal deny rule (both forms) — and every hook entry or status line whose command calls one of `gone`, so no entry is left calling
 * a hook file that is deleted (a hook file kept as changed keeps its entry). A key is dropped only when this removal
 * emptied it. @param {Record<string, any>} settings @param {string[]} gone manifest paths this run deletes
 * @returns {string[]} what was removed */
function stripSettings(settings, gone) {
  /** @param {unknown} h @returns {boolean} */
  const factoryEntry = (h) => typeof h === 'object' && h !== null && (FACTORY_COMMANDS.includes(h.command)
    || (typeof h.command === 'string' && (h.command.match(HOOK_FILE_RE) || []).some((rel) => gone.includes(rel))));
  let entries = 0;
  const hooks = settings.hooks;
  const own = typeof hooks === 'object' && hooks !== null && !Array.isArray(hooks) ? hooks : {};
  for (const [event, groups] of Object.entries(own)) {
    if (!Array.isArray(groups)) continue;
    const before = entries;
    for (const group of [...groups]) {
      if (!Array.isArray(group?.hooks)) continue;
      const kept = group.hooks.filter((/** @type {unknown} */ h) => !factoryEntry(h));
      if (kept.length === group.hooks.length) continue;
      entries += group.hooks.length - kept.length;
      if (kept.length) group.hooks = kept;
      else groups.splice(groups.indexOf(group), 1);
    }
    if (entries > before && !groups.length) delete hooks[event];
  }
  if (entries && !Object.keys(hooks).length) delete settings.hooks;
  const removed = entries ? [`${entries} factory hook ${entries === 1 ? 'entry' : 'entries'}`] : [];
  const permissions = settings.permissions;
  const deny = Array.isArray(permissions?.deny) ? permissions.deny : [];
  const rules = [JOURNAL_DENY, JOURNAL_DENY_OLD].filter((rule) => deny.includes(rule));
  if (rules.length) {
    permissions.deny = deny.filter((/** @type {unknown} */ rule) => rule !== JOURNAL_DENY && rule !== JOURNAL_DENY_OLD);
    if (!permissions.deny.length) delete permissions.deny;
    if (!Object.keys(permissions).length) delete settings.permissions;
    removed.push('deny rule ' + rules.join(', '));
  }
  const line = settings.statusLine;
  if (typeof line?.command === 'string' && (line.command.match(HOOK_FILE_RE) || []).some((rel) => gone.includes(rel))) {
    delete settings.statusLine; // it calls factory.mjs statusline (F4.6): kept only while that file is kept
    removed.push('status line');
  }
  return removed;
}

/** Replace a file through a temp file beside it; a failed write or rename leaves no temp file and throws.
 * @param {string} file @param {string} text */
function replaceFile(file, text) {
  try {
    fs.writeFileSync(file + '.tmp', text);
    fs.renameSync(file + '.tmp', file);
  } catch (e) {
    try {
      fs.unlinkSync(file + '.tmp');
    } catch {
      // never written, or it cannot be removed: the first error is the one reported
    }
    throw e;
  }
}

/** @param {string} root @param {string[]} gone manifest paths this run deletes @param {boolean} apply write the file
 * @returns {[boolean, string]} [something is removed, the outcome line]. Settings that are not valid JSON are never
 * rewritten. */
function settingsStep(root, gone, apply) {
  const file = path.join(root, SETTINGS);
  if (!fs.existsSync(file)) return [false, `${SETTINGS}: not found`];
  try {
    const settings = parseJson(readStrict(file));
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
      throw new JsonError('the top level is not an object');
    }
    const removed = stripSettings(settings, gone);
    if (!removed.length) return [false, `${SETTINGS}: no factory entries`];
    if (apply) replaceFile(file, JSON.stringify(settings, null, 2) + '\n');
    return [true, `${SETTINGS}: ${apply ? 'removed ' : ''}${removed.join(', ')}`];
  } catch (e) {
    if (e instanceof JsonError) {
      return [false, `${SETTINGS}: not valid JSON (${e.message}) — left untouched; remove the factory.sh hook entries by hand`];
    }
    if (typeof e?.errno !== 'number') throw e;
    return [false, `${SETTINGS}: ${e.message} — left untouched; remove the factory.sh hook entries by hand`];
  }
}

/** F8.6: the factory's sections go only when they are unchanged — the manifest's `agents_rules` equals the sha256 of
 * AGENTS.md without `## Stack & commands`; the file then holds a title and that section.
 * @param {string} root @param {string|null} recorded @param {boolean} apply write the file
 * @returns {[boolean, string]} [the sections are removed, the outcome line] */
function agentsStep(root, recorded, apply) {
  const file = path.join(root, AGENTS);
  const bytes = fileBytes(file);
  if (bytes === null) return [false, `${AGENTS}: not found`];
  const text = bytes.toString('utf8');
  if (recorded === null || sha256(agentsRules(text)) !== recorded) return [false, `${AGENTS}: kept — changed in the project`];
  const lines = text.split('\n');
  const from = lines.findIndex((l) => l.trimEnd() === STACK);
  if (from < 0) return [false, `${AGENTS}: kept — no \`${STACK}\` section`];
  const next = lines.findIndex((l, i) => i > from && l.startsWith('## '));
  const section = lines.slice(from, next < 0 ? lines.length : next).join('\n').trimEnd();
  if (!apply) return [true, `${AGENTS}: the factory sections (\`${STACK}\` stays)`];
  try {
    replaceFile(file, `# ${AGENTS}\n\n${section}\n`);
  } catch (e) {
    if (typeof e?.errno !== 'number') throw e;
    return [false, `${AGENTS}: kept — ${e.message}`];
  }
  return [true, `${AGENTS}: kept only \`${STACK}\``];
}

/** Remove the folders the deletions left empty, upwards, never above a factory folder. `rmdir` refuses a folder that
 * still holds a file. @param {string} root @param {string[]} deleted manifest paths */
function removeEmptyFolders(root, deleted) {
  for (const rel of deleted) {
    let dir = path.posix.dirname(rel);
    while (OWNED_DIRS.some((owned) => dir === owned || dir.startsWith(owned + '/'))) {
      try {
        fs.rmdirSync(path.join(root, dir));
      } catch (e) {
        if (typeof e?.errno !== 'number') throw e;
        break;
      }
      dir = path.posix.dirname(dir);
    }
  }
}

/** @param {string} title @param {string[]} items */
function printList(title, items) {
  if (!items.length) return;
  print(`\n${title} (${items.length}):`);
  for (const item of items) print('  ' + item);
}

/** `factory.mjs uninstall` prints the plan and deletes nothing; `uninstall --yes` deletes. F8.7: no usable manifest →
 * nothing is deleted, exit 1. @param {string[]} args @returns {number} exit code */
export function cmdUninstall(args) {
  const apply = args.length === 1 && args[0] === '--yes';
  if (args.length && !apply) {
    eprint('uninstall error: usage: factory.mjs uninstall [--yes] — nothing deleted');
    return 1;
  }
  const root = findProject(process.cwd()) || process.cwd();
  const manifest = readManifest(root);
  if (typeof manifest === 'string') {
    eprint(`uninstall error: ${manifest} — nothing deleted; run \`factory-upgrade\` first (it writes the manifest)`);
    return 1;
  }
  const realRoot = fs.realpathSync(root);
  /** @type {Record<'delete'|'changed'|'missing'|'refused', string[]>} */
  const plan = { delete: [], changed: [], missing: [], refused: [] };
  for (const [rel, hash] of Object.entries(manifest.files)) plan[classify(root, realRoot, rel, hash)].push(rel);
  const REFUSED = 'Not deleted, outside the project or the factory folders';

  if (!apply) {
    const steps = [settingsStep(root, plan.delete, false), agentsStep(root, manifest.agents_rules, false)];
    print(`Uninstall plan for ${root} — nothing deleted yet`);
    print(`\nDelete (${plan.delete.length} unchanged factory files):`);
    for (const rel of plan.delete) print('  ' + rel);
    printList('Keep, changed in the project', plan.changed);
    printList(REFUSED, plan.refused);
    print('\nAlso removed:');
    for (const [removes, line] of steps) if (removes) print('  ' + line);
    print('  ' + MANIFEST);
    printList('Left as is', steps.filter(([removes]) => !removes).map(([, line]) => line));
    print('\nRun `factory.mjs uninstall --yes` to delete.');
    return 0;
  }

  const deleted = [];
  const failed = [];
  for (const rel of plan.delete) {
    try {
      fs.unlinkSync(path.join(root, rel));
      deleted.push(rel);
    } catch (e) {
      if (typeof e?.errno !== 'number') throw e;
      failed.push(`${rel}: ${e.message}`);
    }
  }
  removeEmptyFolders(root, deleted);
  // after the deletes: a hook entry goes only when its hook file is really gone
  const steps = [settingsStep(root, deleted, true), agentsStep(root, manifest.agents_rules, true)];
  print(`Uninstalled from ${root}`);
  print(`Deleted: ${deleted.length} file(s)`);
  printList('Kept, changed in the project', plan.changed);
  printList(REFUSED, plan.refused);
  printList('Not deleted, error', failed);
  print('');
  for (const [, line] of steps) print(line);
  if (failed.length) { // the manifest stays: a rerun finishes the job
    print(`${MANIFEST}: kept — run uninstall again`);
    return 1;
  }
  try {
    fs.unlinkSync(path.join(root, MANIFEST));
  } catch (e) {
    if (typeof e?.errno !== 'number') throw e;
    print(`${MANIFEST}: not deleted — ${e.message}`);
    return 1;
  }
  print(`${MANIFEST}: deleted`);
  return 0;
}
