#!/usr/bin/env bash
# Blocks `git commit` / `git push` that would land directly on main/master.
# PreToolUse hook on the Bash tool. Reads the tool-call JSON on stdin.
# Deliberately no `set -e`: several steps below (grep with no match) are
# expected, normal outcomes here, not errors -- set -e turned those into
# silent script-abort-with-empty-output, which looks identical to "allow".
set -uo pipefail

input="$(cat)"
command="$(printf '%s' "$input" | jq -r '.tool_input.command // empty')"

# Only look at commands that actually invoke git commit/push
if ! printf '%s' "$command" | grep -Eq '(^|[;&|])[[:space:]]*git[[:space:]]+(commit|push)([[:space:]]|$)'; then
  exit 0
fi

repo_root="$(git rev-parse --show-toplevel 2>/dev/null || true)"
[ -n "$repo_root" ] || exit 0

current_branch="$(git -C "$repo_root" rev-parse --abbrev-ref HEAD 2>/dev/null || true)"

is_protected() {
  case "$1" in
    main|master) return 0 ;;
    *) return 1 ;;
  esac
}

block=false
reason=""

if printf '%s' "$command" | grep -Eq '(^|[;&|])[[:space:]]*git[[:space:]]+commit([[:space:]]|$)'; then
  if is_protected "$current_branch"; then
    block=true
    reason="git commit while on '$current_branch' -- create a feature branch first (git checkout -b <name>), commit there, and open a PR. (CLAUDE.md: use feature branches + PRs.)"
  fi
fi

if printf '%s' "$command" | grep -Eq '(^|[;&|])[[:space:]]*git[[:space:]]+push([[:space:]]|$)'; then
  push_args="$(printf '%s' "$command" | grep -Eo 'git[[:space:]]+push[^;&|]*' || true)"
  target_branch="$(printf '%s' "$push_args" | grep -Eo '(main|master)([[:space:]]|$)' || true)"
  target_branch="$(printf '%s' "$target_branch" | tr -d '[:space:]')"
  if [ -n "$target_branch" ]; then
    block=true
    reason="git push targeting '$target_branch' directly -- push a feature branch and open a PR instead."
  elif is_protected "$current_branch"; then
    block=true
    reason="git push while on '$current_branch' with no branch given (would push '$current_branch') -- create a feature branch first, then push and open a PR."
  fi
fi

if [ "$block" = true ]; then
  jq -n --arg reason "$reason" '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$reason}}'
fi
exit 0
