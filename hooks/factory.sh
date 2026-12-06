#!/bin/sh
# Hook entry of the factory runtime: event JSON on stdin → factory.mjs hook [guard | bash | note].
# $1 = how the entry is registered: `guard` (typed command, Skill call) fails closed, `bash` (Bash
# call) and `note` never block on a failure; no argument (an entry installed before modes) → the
# event kind is read from the input.
# No Node.js → the guard is off in every mode: block nothing, warn once per session (F2.7).
# factory.mjs failing on a guard event → exit 2, which blocks.
case "${1:-}" in guard|bash|note) mode=$1 ;; *) mode= ;; esac
input=$(cat)
if ! command -v node >/dev/null 2>&1; then
  sid=$(printf '%s' "$input" | sed -n 's/.*"session_id" *: *"\([A-Za-z0-9_-]*\)".*/\1/p' | head -1)
  # No session id in the input → the calling process stands in for the session. The marker exists →
  # already warned; it cannot be written (unwritable TMPDIR) → warn anyway, never stay silent.
  marker="${TMPDIR:-/tmp}/factory-guard-off-${sid:-ppid-$PPID}"
  (set -C; : > "$marker") 2>/dev/null || [ ! -e "$marker" ] || exit 0
  printf '%s\n' '{"systemMessage":"factory guard is off: Node.js not found — stages and gates are not checked"}'
  exit 0
fi
# The runtime: beside this file (a v2 project's .claude/hooks/), else the plugin's runtime/.
here=$(dirname "$0"); rt="$here/factory.mjs"; [ -f "$rt" ] || rt="$here/../runtime/factory.mjs"
printf '%s' "$input" | node "$rt" hook $mode
code=$?
[ "$mode" = note ] && exit 0
if [ "$mode" = bash ]; then
  [ "$code" = 0 ] || printf '%s\n' '{"systemMessage":"factory guard error: factory.mjs failed — this Bash call was not checked"}'
  exit 0
fi
case "$code" in 0|2) exit "$code" ;; esac
[ "$mode" = guard ] && exit 2
case "$input" in
  *'"hook_event_name":"UserPromptExpansion"'*|*'"hook_event_name": "UserPromptExpansion"'*) exit 2 ;;
  *'"hook_event_name":"PreToolUse"'*|*'"hook_event_name": "PreToolUse"'*) exit 2 ;;
esac
exit 0
