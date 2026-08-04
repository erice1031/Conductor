# ADR 0008: Separate operator commands from orchestration runtime

- Status: accepted
- Date: 2026-08-04

## Decision

Expose typed `plan`, `run`, `build`, `review`, `workspaces`, `inspect`,
`accept`, and `discard` subcommands. Render concise human output by default and
preserve the complete execution envelope behind `--json`.

Keep parsing and rendering pure and independently tested. Keep provider
composition and orchestration in a separate runtime module. Preserve the former
flag syntax temporarily for compatibility.

## Rationale

Raw JSON and positional flags obscure the operator decision points. Explicit
verbs make read-only and mutating operations easier to distinguish, while JSON
mode remains suitable for scripts and future UI integration.

## Consequences

- Invalid commands fail before adapters, Git, or Codex are invoked.
- Errors are one line on stderr with a nonzero exit code.
- Human output intentionally omits most audit detail; `--json` retains it.
- The CLI package publishes a `conductor` executable after build or linking.
