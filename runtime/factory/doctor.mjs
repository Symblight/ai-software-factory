// @ts-check
// `factory doctor` (F10.4): plugin version vs the project's range, the blueprint in use, factory hook entries that
// duplicate the plugin's, project skills shadowing plugin stages, leftover v2 files. Reads only; exit 1 on a finding.
import fs from 'node:fs';
import path from 'node:path';
import { print, eprint } from './io.mjs';
import { ROOT, findProject, blueprintFile, loadBlueprint, BlueprintError } from './project.mjs';
import { FACTORY_JSON, satisfies } from './plugin.mjs';

/** Files a v2 project held as its copy of the factory; the plugin replaces each. */
const V2_FILES = ['.claude/hooks/factory.mjs', '.claude/hooks/factory.sh', '.claude/hooks/factory', '.claude/factory-manifest.json',
  'specs/templates'];
/** A hook command that runs the factory runtime (any install form): the plugin already registers these events. */
const FACTORY_HOOK = /factory\.sh|factory\.mjs["']?\s+hook/;

/** @param {string} root @param {string[]} findings */
function checkVersion(root, findings) {
  let version = null;
  try {
    version = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).version;
  } catch {
    // reported below
  }
  if (typeof version !== 'string') {
    findings.push(`${path.join(ROOT, '.claude-plugin', 'plugin.json')}:0: no plugin version`);
    return;
  }
  const file = path.join(root, FACTORY_JSON);
  if (!fs.existsSync(file)) {
    findings.push(`${FACTORY_JSON}:0: missing — no version range for plugin sf ${version} (\`factory init\` writes it)`);
    return;
  }
  let range;
  try {
    range = JSON.parse(fs.readFileSync(file, 'utf8')).version;
  } catch (e) {
    findings.push(`${FACTORY_JSON}:0: cannot be read: ${e instanceof Error ? e.message : e}`);
    return;
  }
  const ok = typeof range === 'string' ? satisfies(version, range) : null;
  if (ok === true) print(`version: plugin sf ${version} within ${range}`);
  else if (range === undefined) findings.push(`${FACTORY_JSON}:0: has no \`version\` range`);
  else if (ok === null) findings.push(`${FACTORY_JSON}:0: version ${JSON.stringify(range)} is not a semver range`);
  else findings.push(`${FACTORY_JSON}:0: plugin sf ${version} is outside version ${range}`);
}

/** @param {string} root @param {string[]} findings */
function checkBlueprint(root, findings) {
  const used = blueprintFile(root);
  try {
    loadBlueprint(used.file);
    print(`blueprint: ${used.file} (${used.owner})`);
  } catch (e) {
    if (!(e instanceof BlueprintError)) throw e;
    findings.push(`${used.owner === 'project' ? 'blueprint.json' : used.file}:0: blueprint error (${used.owner}): ${e.message}`);
  }
}

/** @param {string} root @param {string[]} findings */
function checkHooks(root, findings) {
  for (const rel of ['.claude/settings.json', '.claude/settings.local.json']) {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) continue;
    let settings;
    try {
      settings = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      findings.push(`${rel}:0: not valid JSON: ${e instanceof Error ? e.message : e}`);
      continue;
    }
    const hooks = settings && typeof settings === 'object' ? settings.hooks : null;
    if (!hooks || typeof hooks !== 'object') continue;
    for (const [event, groups] of Object.entries(hooks)) {
      for (const group of Array.isArray(groups) ? groups : []) {
        for (const h of Array.isArray(group?.hooks) ? group.hooks : []) {
          if (typeof h?.command === 'string' && FACTORY_HOOK.test(h.command)) {
            const where = event + (group.matcher ? ` ${group.matcher}` : '');
            findings.push(`${rel}:0: hook ${where} runs \`${h.command}\` — the plugin registers it too, the event runs twice`);
          }
        }
      }
    }
  }
}

/** @param {string} root @param {string[]} findings */
function checkSkills(root, findings) {
  const own = path.join(root, '.claude', 'skills');
  if (!fs.existsSync(own)) return;
  const stages = new Set(fs.readdirSync(path.join(ROOT, 'skills')));
  for (const name of fs.readdirSync(own).sort()) {
    if (stages.has(name)) findings.push(`.claude/skills/${name}:0: project skill shadows the plugin stage — \`/${name}\` runs it, not /sf:${name}`);
  }
}

/** @param {string} root @param {string[]} findings */
function checkV2(root, findings) {
  for (const rel of V2_FILES) {
    if (fs.existsSync(path.join(root, rel))) findings.push(`${rel}:0: leftover v2 file — \`factory migrate-plugin\` removes it`);
  }
  const agents = path.join(root, '.claude', 'agents');
  if (!fs.existsSync(agents)) return;
  for (const f of fs.readdirSync(agents).sort()) {
    if (/^factory-.*\.md$/.test(f)) findings.push(`.claude/agents/${f}:0: leftover v2 file — the plugin ships sf:${f.slice(0, -3)}`);
  }
}

/** `factory doctor`. @param {string[]} args @returns {number} exit code */
export function cmdDoctor(args) {
  if (args.length) {
    eprint('usage: factory doctor');
    return 1;
  }
  const root = findProject(process.cwd());
  if (root === null) {
    eprint('doctor error: no specs/README.md at or above ' + process.cwd());
    return 1;
  }
  /** @type {string[]} */
  const findings = [];
  checkVersion(root, findings);
  checkBlueprint(root, findings);
  checkHooks(root, findings);
  checkSkills(root, findings);
  checkV2(root, findings);
  for (const f of findings) eprint(f);
  print(findings.length ? `doctor: ${findings.length} finding(s)` : 'doctor: ok');
  return findings.length ? 1 : 0;
}
