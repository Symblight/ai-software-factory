#!/usr/bin/env node
// @ts-check
// Factory runtime: Node.js >= 16, built-in modules only. This file is the CLI entry; the modules are in ./factory/:
//   io.mjs        the strict JSON reader, strict file reading, collected stdout / stderr
//   project.mjs   blueprint.json (load, check) and readers of specs/, AGENTS.md, git
//   journal.mjs   specs/journal.jsonl: read, append, lock, README stage sync
//   rules.mjs     entry conditions, hard gates and approvals, the Deploy command guard
//   hook.mjs      one Claude Code hook event (modes guard | bash | note)
//   commands.mjs  board, install, migrate, manifest
//   remove.mjs    uninstall
//   ticket.mjs    local tickets in specs/tickets.md
//   statusline.mjs  the Claude Code status line
//   links.mjs     the repository and tickets links, `repo`
//
// Usage: factory.mjs check [<blueprint.json>]
//        factory.mjs hook [guard | bash | note]   (Claude Code hook event JSON on stdin)
//        factory.mjs board                        (flow metrics from specs/journal.jsonl)
//        factory.mjs install                      (hook entries + the journal Edit deny → .claude/settings.json)
//        factory.mjs migrate                      (start specs/journal.jsonl; `migrated` approvals for passed gates)
//        factory.mjs manifest <factory copy dir>  (factory files the project holds unchanged → .claude/factory-manifest.json)
//        factory.mjs uninstall [--yes]            (the plan; --yes deletes the manifest files that are unchanged)
//        factory.mjs statusline                   (Claude Code status-line JSON on stdin → one line)
//        factory.mjs repo [open]                  (the origin web URL; open → in the browser)
//        factory.mjs ticket list | next | take <id> | set <id> <todo | progress | review | done>
import { streams, eprint } from './factory/io.mjs';
import { cmdCheck } from './factory/project.mjs';
import { cmdHook } from './factory/hook.mjs';
import { cmdBoard, cmdInstall, cmdManifest, cmdMigrate } from './factory/commands.mjs';
import { cmdUninstall } from './factory/remove.mjs';
import { cmdTicket } from './factory/ticket.mjs';
import { cmdStatusline } from './factory/statusline.mjs';
import { cmdRepo } from './factory/links.mjs';

/** @type {Record<string, (args: string[]) => number>} */
const COMMANDS = {
  board: cmdBoard, check: cmdCheck, hook: cmdHook, install: cmdInstall, manifest: cmdManifest, migrate: cmdMigrate,
  repo: cmdRepo, statusline: cmdStatusline, ticket: cmdTicket, uninstall: cmdUninstall,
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

try {
  process.exitCode = main(process.argv.slice(2));
} finally {
  if (streams.out) process.stdout.write(streams.out);
  if (streams.err) process.stderr.write(streams.err);
}
