#!/bin/sh
# Stop hook (AGENTS.md rule 1): when code changed, run the project's Test command.
# Red tests block the stop once (exit 2); the message goes back to the agent.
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
out=$(sh -c "$cmd" 2>&1) && exit 0
{
  printf 'Test command failed: %s\nFix the code; never weaken or skip a test.\n' "$cmd"
  printf '%s\n' "$out" | tail -20
} >&2
exit 2
