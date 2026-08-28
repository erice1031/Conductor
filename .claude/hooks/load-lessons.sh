#!/usr/bin/env bash
# SessionStart hook: surfaces tasks/lessons.md into context if present.
set -euo pipefail
repo_root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
lessons="$repo_root/tasks/lessons.md"
if [ -f "$lessons" ]; then
  content="$(cat "$lessons")"
  jq -n --arg content "$content" '{hookSpecificOutput:{hookEventName:"SessionStart",additionalContext:("Project lessons (tasks/lessons.md) -- read before starting work:\n\n" + $content)}}'
fi
exit 0
