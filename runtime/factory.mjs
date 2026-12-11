#!/usr/bin/env node
// @ts-check
// Factory runtime: Node.js >= 16, built-in modules only. This file is the CLI entry; the modules are in ./factory/:
//   io.mjs        the strict JSON reader, strict file reading, collected stdout / stderr
//   project.mjs   blueprint.json (load, check) and readers of specs/, AGENTS.md, git
//   journal.mjs   specs/journal.jsonl: read, append, lock, README stage sync
//   rules.mjs     entry conditions, hard gates and approvals, the Deploy command guard
//   hook.mjs      one Claude Code hook event (modes guard | bash | note)
//   commands.mjs  board, next, status, install, migrate, manifest
//   meter.mjs     tokens of a session transcript → the journal (Stop, SubagentStop)
//   remove.mjs    uninstall
//   ticket.mjs    local tickets in specs/tickets.md
//   statusline.mjs  the Claude Code status line
//   links.mjs     the repository and tickets links, `repo`
//
// Usage: factory.mjs check [<blueprint.json>]         (in a project, no argument: also lints specs/*.md)
//        factory.mjs hook [guard | bash | note]   (Claude Code hook event JSON on stdin)
//        factory.mjs board                        (flow metrics from specs/journal.jsonl)
//        factory.mjs next <stage> [<blueprint.json>] (the stage's transitions: command — condition; ▶ = holds)
//        factory.mjs gates <stage> [<blueprint.json>] (the stage's gates: name · hard | soft — condition; default: …)
//        factory.mjs status <artifact> <status> [<stage>] (one README Artifacts row, and the Stage line)
//        factory.mjs install                      (hook entries + the journal Edit deny → .claude/settings.json)
//        factory.mjs migrate                      (start specs/journal.jsonl; `migrated` approvals for passed gates)
//        factory.mjs manifest <factory copy dir>  (factory files the project holds unchanged → .claude/factory-manifest.json)
//        factory.mjs uninstall [--yes]            (the plan; --yes deletes the manifest files that are unchanged)
//        factory.mjs statusline                   (Claude Code status-line JSON on stdin → one line)
//        factory.mjs repo [open]                  (the origin web URL; open → in the browser)
//        factory.mjs ticket list | next | take <id> | set <id> <todo | progress | review | done>
//        factory.mjs init [<folder>]                 (a project skeleton on the plugin; never overwrites)
//        factory.mjs packet <build T<n> | review | verify>   (a subagent's context packet)
//        factory.mjs migrate-plugin                  (a v2 project → the plugin sf)
//        factory.mjs doctor                          (plugin version, blueprint, duplicate hooks, shadowing skills, v2 leftovers)
import { streams, eprint } from './factory/io.mjs';
import { cmdCheck } from './factory/project.mjs';
import { cmdHook } from './factory/hook.mjs';
import { cmdBoard, cmdGates, cmdInstall, cmdManifest, cmdMigrate, cmdNext, cmdStatus } from './factory/commands.mjs';
import { cmdUninstall } from './factory/remove.mjs';
import { cmdTicket } from './factory/ticket.mjs';
import { cmdStatusline } from './factory/statusline.mjs';
import { cmdRepo } from './factory/links.mjs';
import { cmdInit } from './factory/init.mjs';
import { cmdPacket } from './factory/packet.mjs';
import { cmdDoctor } from './factory/doctor.mjs';
import { cmdMigratePlugin } from './factory/migrate-plugin.mjs';

/** @type {Record<string, (args: string[]) => number>} */
const COMMANDS = {
  board: cmdBoard, check: cmdCheck, doctor: cmdDoctor, gates: cmdGates, hook: cmdHook, init: cmdInit, install: cmdInstall, manifest: cmdManifest,
  migrate: cmdMigrate, 'migrate-plugin': cmdMigratePlugin, next: cmdNext,
  packet: cmdPacket, repo: cmdRepo, status: cmdStatus, statusline: cmdStatusline, ticket: cmdTicket, uninstall: cmdUninstall,
};

/** @param {string[]} args the command and its arguments @returns {number} exit code */
function main(args) {
  const run = args.length ? COMMANDS[args[0]] : undefined;
  if (!run || !Object.prototype.hasOwnProperty.call(COMMANDS, args[0])) {
    eprint('usage: factory.mjs ' + Object.keys(COMMANDS).join(' | '));
    return 1;
  }
  return run(args.slice(1));
}

/** Commands whose stderr is not an error report: the hook talks to Claude Code, the status line always exits 0. */
const NOT_REPORTS = new Set(['hook', 'statusline']);

/**
 * F10.5: a failing command reports every error line as `<file>:<line>: <reason>`. A line that names a file
 * gets it as `<file>` (line from its `line N`, else 0 = the whole file), reason kept whole; no file → `factory:0`.
 * @param {string} err @returns {string}
 */
export function asFileLineErrors(err) {
  return err.split('\n').map((line) => {
    if (!line || /^[^\s:]+:\d+: /.test(line)) return line;
    const file = /(?:^|\s)((?:\/|\.{1,2}\/|[\w-]+\/)?[^\s:'"`]*[./][^\s:'"`]*): /.exec(line);
    if (!file) return `factory:0: ${line.trimStart()}`;
    const at = /\bline (\d+)\b/.exec(line.slice(file.index + file[0].length));
    return `${file[1]}:${at ? at[1] : 0}: ${line.trimStart()}`;
  }).join('\n');
}

const argv = process.argv.slice(2);
try {
  process.exitCode = main(argv);
  if (process.exitCode !== 0 && !NOT_REPORTS.has(argv[0])) streams.err = asFileLineErrors(streams.err);
} catch (e) {
  if (NOT_REPORTS.has(argv[0])) throw e;
  streams.err += `factory:0: internal error: ${e && e.message}\n`; // F10.5: never a stack trace
  process.exitCode = 1;
} finally {
  if (streams.out) process.stdout.write(streams.out);
  if (streams.err) process.stderr.write(streams.err);
}
