export type CliCommand =
  | { readonly kind: "help"; readonly json: false }
  | ((
      | { readonly kind: "plan"; readonly goal: string }
      | { readonly kind: "build"; readonly goal: string }
      | { readonly kind: "run"; readonly goal: string }
      | {
          readonly kind: "review";
          readonly taskId: string;
          readonly focus?: string;
        }
      | { readonly kind: "workspaces" }
      | { readonly kind: "tasks"; readonly limit: number }
      | { readonly kind: "show"; readonly taskId: string }
      | { readonly kind: "workflow"; readonly workflowId: string }
      | {
          readonly kind: "reconcile-workflow";
          readonly workflowId: string;
          readonly asOf?: string;
        }
      | { readonly kind: "cancel"; readonly taskId: string }
      | { readonly kind: "inspect"; readonly taskId: string }
      | {
          readonly kind: "accept";
          readonly taskId: string;
          readonly branch: string;
        }
      | { readonly kind: "discard"; readonly taskId: string }
      | {
          readonly kind: "propose-pr";
          readonly taskId: string;
          readonly baseBranch: string;
          readonly title: string;
        }
      | {
          readonly kind: "remember";
          readonly source: string;
          readonly content: string;
          readonly expiresAt?: string;
        }
      | {
          readonly kind: "decide";
          readonly sourceUri: string;
          readonly content: string;
        }
      | { readonly kind: "recall"; readonly query: string }
      | {
          readonly kind: "redact-memory";
          readonly entryId: string;
          readonly reason: string;
        }
      | {
          readonly kind: "delete-memory";
          readonly entryId: string;
          readonly reason: string;
        }
      | { readonly kind: "prune-memory"; readonly asOf?: string }
      | { readonly kind: "memory-conflicts" }
    ) & {
      readonly json: boolean;
      readonly idempotencyKey?: string;
    });

const legacy: Readonly<Record<string, string>> = {
  "--build": "build",
  "--workflow": "run",
  "--review": "review",
  "--workspaces": "workspaces",
  "--inspect": "inspect",
  "--accept": "accept",
  "--discard": "discard",
  "--cancel": "cancel",
};

export function parseCommand(arguments_: readonly string[]): CliCommand {
  const { args, options, expiresAt } = parseGlobalOptions(arguments_);
  if (
    args.length === 0 ||
    args[0] === "help" ||
    args[0] === "--help" ||
    args[0] === "-h"
  ) {
    return { kind: "help", json: false };
  }
  const first = args[0] ?? "";
  const name = legacy[first] ?? first;
  const values = args.slice(1);
  if (expiresAt !== undefined && name !== "remember") {
    throw new Error("--expires-at is only valid with remember.");
  }
  switch (name) {
    case "plan":
    case "build":
    case "run":
      return {
        kind: name,
        goal: requireJoined(values, `${name} requires a goal.`),
        ...options,
      };
    case "review": {
      const taskId = requireValue(
        values[0],
        "review requires a builder task ID.",
      );
      const focus = values.slice(1).join(" ").trim();
      return {
        kind: "review",
        taskId,
        ...(focus.length === 0 ? {} : { focus }),
        ...options,
      };
    }
    case "workspaces":
      if (values.length > 0) {
        throw new Error("workspaces accepts no arguments.");
      }
      return { kind: "workspaces", ...options };
    case "tasks": {
      if (values.length > 1) {
        throw new Error("tasks accepts at most one limit.");
      }
      const limit = values.length === 0 ? 20 : Number(values[0]);
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
        throw new Error("tasks limit must be an integer between 1 and 200.");
      }
      return { kind: "tasks", limit, ...options };
    }
    case "show":
      return {
        kind: "show",
        taskId: requireSingle(values, "show requires one task ID."),
        ...options,
      };
    case "workflow":
      return {
        kind: "workflow",
        workflowId: requireSingle(values, "workflow requires one workflow ID."),
        ...options,
      };
    case "reconcile-workflow":
      if (values.length < 1 || values.length > 2) {
        throw new Error(
          "reconcile-workflow requires a workflow ID and optional ISO timestamp.",
        );
      }
      if (values[1] !== undefined && !Number.isFinite(Date.parse(values[1]))) {
        throw new Error("reconcile-workflow timestamp must be valid ISO time.");
      }
      return {
        kind: "reconcile-workflow",
        workflowId: values[0]!,
        ...(values[1] === undefined ? {} : { asOf: values[1] }),
        ...options,
      };
    case "cancel":
      return {
        kind: "cancel",
        taskId: requireSingle(values, "cancel requires one task ID."),
        ...options,
      };
    case "inspect":
      return {
        kind: "inspect",
        taskId: requireSingle(values, "inspect requires one builder task ID."),
        ...options,
      };
    case "accept":
      if (values.length !== 2) {
        throw new Error("accept requires a builder task ID and branch name.");
      }
      return {
        kind: "accept",
        taskId: values[0]!,
        branch: values[1]!,
        ...options,
      };
    case "discard":
      return {
        kind: "discard",
        taskId: requireSingle(values, "discard requires one builder task ID."),
        ...options,
      };
    case "propose-pr":
      if (values.length < 3) {
        throw new Error(
          "propose-pr requires a builder task ID, base branch, and title.",
        );
      }
      return {
        kind: "propose-pr",
        taskId: values[0]!,
        baseBranch: values[1]!,
        title: values.slice(2).join(" "),
        ...options,
      };
    case "remember":
      if (values.length < 2) {
        throw new Error("remember requires a provenance source and content.");
      }
      return {
        kind: "remember",
        source: values[0]!,
        content: values.slice(1).join(" "),
        ...(expiresAt === undefined ? {} : { expiresAt }),
        ...options,
      };
    case "decide":
      if (values.length < 2) {
        throw new Error("decide requires a source URI and decision text.");
      }
      return {
        kind: "decide",
        sourceUri: values[0]!,
        content: values.slice(1).join(" "),
        ...options,
      };
    case "recall":
      return {
        kind: "recall",
        query: requireJoined(values, "recall requires a query."),
        ...options,
      };
    case "redact-memory":
    case "delete-memory":
      if (values.length < 2) {
        throw new Error(`${name} requires a memory ID and reason.`);
      }
      return {
        kind: name,
        entryId: values[0]!,
        reason: values.slice(1).join(" "),
        ...options,
      };
    case "prune-memory":
      if (values.length > 1) {
        throw new Error("prune-memory accepts at most one ISO timestamp.");
      }
      if (values[0] !== undefined && !Number.isFinite(Date.parse(values[0]))) {
        throw new Error("prune-memory timestamp must be valid ISO time.");
      }
      return {
        kind: "prune-memory",
        ...(values[0] === undefined ? {} : { asOf: values[0] }),
        ...options,
      };
    case "memory-conflicts":
      if (values.length > 0) {
        throw new Error("memory-conflicts accepts no arguments.");
      }
      return { kind: "memory-conflicts", ...options };
    default:
      return { kind: "plan", goal: args.join(" "), ...options };
  }
}

function parseGlobalOptions(arguments_: readonly string[]): {
  readonly args: readonly string[];
  readonly options: {
    readonly json: boolean;
    readonly idempotencyKey?: string;
  };
  readonly expiresAt?: string;
} {
  const args: string[] = [];
  let json = false;
  let idempotencyKey: string | undefined;
  let expiresAt: string | undefined;
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index]!;
    if (argument === "--json") {
      json = true;
    } else if (argument === "--idempotency-key") {
      if (idempotencyKey !== undefined) {
        throw new Error("--idempotency-key may be specified only once.");
      }
      const value = arguments_[index + 1];
      if (
        value === undefined ||
        !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,179}$/.test(value)
      ) {
        throw new Error(
          "--idempotency-key requires 1-180 letters, digits, or . _ : / - characters.",
        );
      }
      idempotencyKey = value;
      index += 1;
    } else if (argument === "--expires-at") {
      if (expiresAt !== undefined) {
        throw new Error("--expires-at may be specified only once.");
      }
      const value = arguments_[index + 1];
      if (value === undefined || !Number.isFinite(Date.parse(value))) {
        throw new Error("--expires-at requires a valid ISO timestamp.");
      }
      expiresAt = value;
      index += 1;
    } else {
      args.push(argument);
    }
  }
  return {
    args,
    options: {
      json,
      ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
    },
    ...(expiresAt === undefined ? {} : { expiresAt }),
  };
}

function requireJoined(values: readonly string[], message: string): string {
  const value = values.join(" ").trim();
  if (value.length === 0) throw new Error(message);
  return value;
}

function requireValue(value: string | undefined, message: string): string {
  if (value === undefined || value.length === 0) throw new Error(message);
  return value;
}

function requireSingle(values: readonly string[], message: string): string {
  if (values.length !== 1) throw new Error(message);
  return values[0]!;
}

export const usage = `Conductor — subscription-authenticated AI operations

Usage:
  conductor plan <goal>                 Create a read-only plan
  conductor run <coding goal>           Build, review, then await your decision
  conductor build <coding goal>         Run only the approved builder
  conductor review <task-id>            Review uncommitted builder changes
  conductor tasks [limit]               List recent durable tasks
  conductor show <task-id>              Show task, execution, and audit details
  conductor workflow <workflow-id>      Show durable workflow graph and steps
  conductor reconcile-workflow <id>     Fail stale leased steps for recovery
  conductor cancel <task-id>            Cancel or request cancellation
  conductor workspaces                  List managed builder workspaces
  conductor inspect <task-id>           Inspect workspace status
  conductor accept <task-id> <branch>   Attach accepted work to a new branch
  conductor discard <task-id>           Delete a workspace and its changes
  conductor propose-pr <id> <base> <title>
                                         Approve an exact draft PR proposal
  conductor remember <source> <content>  Store approved knowledge with provenance
  conductor decide <source-uri> <text>   Store an approved project decision
  conductor recall <query>               Search shared memory
  conductor redact-memory <id> <reason>  Irreversibly redact stored content
  conductor delete-memory <id> <reason>  Permanently delete a memory
  conductor prune-memory [ISO-time]      Delete memories past retention
  conductor memory-conflicts             Find differing values for one source

Options:
  --json                                Emit machine-readable JSON
  --idempotency-key <key>               Safely reuse a durable task on retry
  --expires-at <ISO-time>                Set retention expiry for remember
  -h, --help                            Show this help
`;
