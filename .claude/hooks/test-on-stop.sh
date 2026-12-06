#!/bin/sh
# Stop hook (AGENTS.md rule 1): when code changed, run the project's Test command.
# Red tests block the stop once (exit 2); the message goes back to the agent.
# Code + Test command unchanged since the last run (green, or red already reported) → no run, no block.
input=$(cat)
case "$input" in *'"stop_hook_active":true'*|*'"stop_hook_active": true'*) exit 0 ;; esac
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
[ -f specs/tasks.md ] || exit 0
[ -n "$(git status --short -- . ':!specs' ':!AGENTS.md' 2>/dev/null)" ] || exit 0
line=$(sed -n 's/^- Test: *//p' AGENTS.md | head -1)
case "$line" in
  *'`'*) cmd=$(printf '%s' "$line" | sed 's/^[^`]*`\([^`]*\)`.*/\1/') ;;
  *) cmd=$line ;;
esac
case "$cmd" in ''|TODO*|none*|—*) exit 0 ;; esac
state="$(git rev-parse --git-dir)/factory-test-on-stop"
key=$({
  printf '%s\n' "$cmd"
  git diff HEAD -- . ':!specs' ':!AGENTS.md' 2>/dev/null || { git diff --cached -- . ':!specs' ':!AGENTS.md'; git diff -- . ':!specs' ':!AGENTS.md'; }
  git ls-files -z -o --exclude-standard -- . ':!specs' ':!AGENTS.md' | xargs -0 sh -c '[ $# -eq 0 ] || cat -- "$@"' sh
} | cksum)
case "$(cat "$state" 2>/dev/null)" in "green $key"|"red $key") exit 0 ;; esac
if out=$(sh -c "$cmd" 2>&1); then printf 'green %s\n' "$key" > "$state"; exit 0; fi
printf 'red %s\n' "$key" > "$state"
{
  printf 'Test command failed: %s\nFix the code; never weaken or skip a test.\n' "$cmd"
  printf '/build at its attempt limit → no new attempt: report and stop.\n'
  printf '%s\n' "$out" | tail -20
} >&2
exit 2
