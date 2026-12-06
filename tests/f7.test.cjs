'use strict';
// F7 — containerization choice (specs/PRODUCT.md → F7.1–F7.7). There is no program for F7: the "system" is
// the /tech-plan skill text and the stack.yml template, so every test reads those two real files (read-only).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { REPO, repoPath } = require('./helpers.cjs');

const OPTIONS = ['none', 'docker', 'kubernetes', 'pm2'];
const readRepo = (rel) => fs.readFileSync(repoPath(rel), 'utf8');
const skill = () => readRepo('.claude/skills/tech-plan/SKILL.md');
const template = () => readRepo('specs/templates/stack.yml');

/** Lower case, markdown emphasis / code marks removed, whitespace runs → one space (line wraps vanish). */
const norm = (s) => s.toLowerCase().replace(/[`*]/g, '').replace(/\s+/g, ' ').trim();

/** Raw text of the skill's `## <name>` section, up to the next `## ` heading. */
function section(name) {
  const lines = skill().split('\n');
  const start = lines.indexOf('## ' + name);
  assert.ok(start !== -1, 'the skill has a `## ' + name + '` section');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
}

/** Normalised text of the interview bullet "- `<choice>` → …" (with its wrapped lines): what the choice plans. */
function choice(name) {
  const lines = section('Stack interview').split('\n');
  const start = lines.findIndex((l) => l.trim().startsWith('- `' + name + '` →'));
  assert.ok(start !== -1, 'Stack interview has a bullet "- `' + name + '` → …"');
  const out = [lines[start]];
  for (const l of lines.slice(start + 1)) {
    if (!l.trim() || /^\s*(- |\d+\. )/.test(l)) break;
    out.push(l);
  }
  return norm(out.join(' '));
}

/** The template's keys in file order, and the `containers` line split into value / comment. */
function parseTemplate() {
  const keys = [];
  let containers = null;
  for (const line of template().split('\n')) {
    const m = /^([a-z_]+):\s*(\S+)\s*(?:#\s*(.*))?$/.exec(line);
    if (!m) continue;
    keys.push(m[1]);
    if (m[1] === 'containers') containers = { value: m[2], comment: m[3] || '' };
  }
  return { keys, containers };
}

test('F7.1 the containerization choice is asked right after architecture, for every size, with none / docker / kubernetes / pm2', () => {
  const interview = norm(section('Stack interview'));
  assert.ok(!/containers is never asked/.test(interview), 'the old rule "containers is never asked" is gone');
  assert.match(interview, /containers[^.]*mandatory/, 'the containers question is mandatory');
  assert.match(interview, /containers[^.]*asked right after architecture/, 'asked right after `architecture`');
  assert.match(interview, /containers[^.]*for every size/, 'for every project size');
  assert.match(interview, /except containers: always asked, never filled from the specs/, 'step 1 never pre-fills `containers`');
  assert.match(interview, /exactly the options none, docker, kubernetes, pm2(?![\w,])/, 'exactly the four options, in this order');
  assert.ok(!/dockerfile \| compose/.test(norm(skill())), 'the old option list `dockerfile | compose` is gone');
  // size: small asks it too
  const small = norm(section('Size'));
  assert.match(small, /stack interview asks only language, storage and containers/, 'size small asks `containers` too');
});

test('F7.2 docker plans a Dockerfile and a compose.yaml for the local run', () => {
  const docker = choice('docker');
  assert.match(docker, /a dockerfile and a compose\.yaml for the local run/);
  assert.ok(!/k8s|ecosystem\.config/.test(docker), 'no kubernetes or pm2 file under docker');
});

test('F7.3 kubernetes plans a Dockerfile and plain manifests in k8s/, deployed with kubectl apply, never a Helm chart', () => {
  const k8s = choice('kubernetes');
  assert.match(k8s, /a dockerfile and plain manifests in k8s\//);
  assert.match(k8s, /deployment, service; ingress and a secret stub when the product needs them/);
  assert.match(k8s, /deployed with kubectl apply/);
  assert.match(k8s, /never a helm chart/);
  assert.ok(!/compose\.yaml|ecosystem\.config/.test(k8s), 'no compose or pm2 file under kubernetes');
  // nothing in the skill forbids Kubernetes any more; Helm is named only to forbid it
  const all = norm(skill());
  assert.ok(!/never[^.:;→]*kubernetes/.test(all), 'no clause of the skill says "never … Kubernetes"');
  const helm = [...all.matchAll(/helm/g)];
  assert.ok(helm.length >= 2, 'Helm is named in the kubernetes bullet and in rule 3');
  for (const m of helm) assert.match(all.slice(Math.max(0, m.index - 10), m.index), /never a $/, 'every Helm mention is "never a Helm …"');
  assert.match(norm(section('Rules')), /never a helm chart/, 'rule 3 keeps Helm forbidden');
});

test('F7.4 pm2 plans ecosystem.config.cjs and the package.json scripts pm2:start / stop / restart / logs, nothing installed', () => {
  const pm2 = choice('pm2');
  assert.match(pm2, /ecosystem\.config\.cjs and the package\.json scripts pm2:start, pm2:stop, pm2:restart, pm2:logs/);
  assert.match(pm2, /nothing installed/);
  assert.ok(!/dockerfile|compose\.yaml|k8s/.test(pm2), 'no container file under pm2');
});

test('F7.5 none plans no container file and no process-manager file', () => {
  const none = choice('none');
  assert.match(none, /no container file and no process-manager file/);
  assert.ok(!/dockerfile|compose\.yaml|k8s|ecosystem\.config/.test(none), 'no file is named under none');
});

test('F7.6 pm2 is offered only when the project\'s runtime is Node.js', () => {
  const interview = norm(section('Stack interview'));
  assert.match(interview, /pm2 (is )?offered only when the project's runtime is node\.js/);
  assert.match(interview, /stack\.yml pm2 with a runtime that is not node\.js → ask again/, 'a stored `pm2` without Node.js is asked again');
});

test('F7.7 a containers value in stack.yml outside the four options makes the question asked again', () => {
  const interview = norm(section('Stack interview'));
  assert.match(interview, /stack\.yml[^.]*containers value outside the four options[^.]*ask again/);
});

test('F7 e2e (document-level: no program — stack.yml template read as /tech-plan would, with the interview section)', () => {
  // 1. /tech-plan copies the template and walks its keys in file order
  const interview = norm(section('Stack interview'));
  assert.match(interview, /missing → copy \$\{claude_plugin_root\}\/templates\/stack\.yml/);
  assert.match(interview, /ask each key still todo, in file order/);
  const { keys, containers } = parseTemplate();
  assert.deepStrictEqual(keys, [...new Set(keys)], 'no key twice');
  assert.ok(keys.includes('architecture') && containers, 'the template has `architecture` and `containers`');
  assert.strictEqual(keys.indexOf('containers'), keys.indexOf('architecture') + 1, '`containers` is the key right after `architecture`');
  // 2. the key reaches the interview as a question: TODO, not a pre-set default
  assert.strictEqual(containers.value, 'TODO', 'a new stack.yml asks the containers question');
  // 3. the comment lists the four options — the same list, in the same order, as the skill's question
  const listed = containers.comment.split(/[(—]/)[0].split('|').map((s) => s.trim());
  assert.deepStrictEqual(listed, OPTIONS, 'the `containers` comment lists exactly the four options');
  assert.ok(interview.includes('exactly the options ' + OPTIONS.join(', ')), 'the skill asks the same four options');
  assert.match(containers.comment.toLowerCase(), /pm2[^|]*node\.js/, 'the comment says pm2 needs Node.js');
  assert.ok(!/dockerfile|compose/.test(containers.comment), 'the old values are gone from the comment');
  // 4. every option of the question has its Scaffold bullet, and the bullets sit under `## Run & deploy → Scaffold`
  for (const o of OPTIONS) assert.ok(choice(o).length > 0);
  assert.match(interview, /containers → ## run & deploy → scaffold/);
  // 5. both files stay within the line limit (AGENTS.md rule 5); the skill's frontmatter is exempt
  for (const [rel, text] of [['specs/templates/stack.yml', template()], ['## Stack interview', section('Stack interview')]]) {
    text.split('\n').forEach((l, i) => assert.ok([...l].length <= 160, rel + ' line ' + (i + 1) + ' is ≤ 160 chars'));
  }
});
