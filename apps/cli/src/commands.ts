export type CliCommand =
  | { readonly kind: "help"; readonly json: false }
  | { readonly kind: "plan"; readonly goal: string; readonly json: boolean }
  | { readonly kind: "build"; readonly goal: string; readonly json: boolean }
  | { readonly kind: "run"; readonly goal: string; readonly json: boolean }
  | {
      readonly kind: "review";
      readonly taskId: string;
      readonly focus?: string;
      readonly json: boolean;
    }
  | { readonly kind: "workspaces"; readonly json: boolean }
  | { readonly kind: "tasks"; readonly limit: number; readonly json: boolean }
  | {
      readonly kind: "show";
      readonly taskId: string;
      readonly json: boolean;
    }
  | {
      readonly kind: "inspect";
      readonly taskId: string;
      readonly json: boolean;
    }
  | {
      readonly kind: "accept";
      readonly taskId: string;
      readonly branch: string;
      readonly json: boolean;
    }
  | {
      readonly kind: "discard";
      readonly taskId: string;
      readonly json: boolean;
    };

const legacy: Readonly<Record<string, string>> = {
  "--build": "build",
  "--workflow": "run",
  "--review": "review",
  "--workspaces": "workspaces",
  "--inspect": "inspect",
  "--accept": "accept",
  "--discard": "discard",
};

export function parseCommand(arguments_: readonly string[]): CliCommand {
  const json = arguments_.includes("--json");
  const args = arguments_.filter((argument) => argument !== "--json");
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
  switch (name) {
    case "plan":
    case "build":
    case "run":
      return {
        kind: name,
        goal: requireJoined(values, `${name} requires a goal.`),
        json,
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
        json,
      };
    }
    case "workspaces":
      if (values.length > 0) {
        throw new Error("workspaces accepts no arguments.");
      }
      return { kind: "workspaces", json };
    case "tasks": {
      if (values.length > 1) {
        throw new Error("tasks accepts at most one limit.");
      }
      const limit = values.length === 0 ? 20 : Number(values[0]);
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
        throw new Error("tasks limit must be an integer between 1 and 200.");
      }
      return { kind: "tasks", limit, json };
    }
    case "show":
      return {
        kind: "show",
        taskId: requireSingle(values, "show requires one task ID."),
        json,
      };
    case "inspect":
      return {
        kind: "inspect",
        taskId: requireSingle(values, "inspect requires one builder task ID."),
        json,
      };
    case "accept":
      if (values.length !== 2) {
        throw new Error("accept requires a builder task ID and branch name.");
      }
      return { kind: "accept", taskId: values[0]!, branch: values[1]!, json };
    case "discard":
      return {
        kind: "discard",
        taskId: requireSingle(values, "discard requires one builder task ID."),
        json,
      };
    default:
      return { kind: "plan", goal: args.join(" "), json };
  }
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
  conductor workspaces                  List managed builder workspaces
  conductor inspect <task-id>           Inspect workspace status
  conductor accept <task-id> <branch>   Attach accepted work to a new branch
  conductor discard <task-id>           Delete a workspace and its changes

Options:
  --json                                Emit machine-readable JSON
  -h, --help                            Show this help
`;
