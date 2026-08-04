import type { CliCommand } from "./commands.js";

export function renderHuman(command: CliCommand, value: unknown): string {
  const root = asRecord(value);
  if (command.kind === "run") {
    const workflow = asRecord(root.workflow);
    const builderTask = asRecord(workflow.builderTask);
    const review = asRecord(workflow.reviewExecution);
    const id = stringValue(builderTask.id);
    return [
      "Build and review complete.",
      `Workspace: ${id}`,
      "",
      "Review:",
      outputText(review.output),
      "",
      "No branch or deletion action was taken.",
      `Inspect: conductor inspect ${id}`,
    ].join("\n");
  }
  const result = asRecord(root.result);
  if (command.kind === "workspaces") {
    const items = Array.isArray(result.output) ? result.output : [];
    if (items.length === 0) return "No active builder workspaces.";
    return items
      .map((item) => {
        const workspace = asRecord(item);
        return [
          stringValue(workspace.taskId),
          workspace.dirty === true ? "modified" : "clean",
          stringValue(workspace.branch, "detached"),
        ].join("  ");
      })
      .join("\n");
  }
  if (command.kind === "inspect") {
    const output = asRecord(result.output);
    return [
      `Workspace: ${command.taskId}`,
      `Path: ${stringValue(output.path)}`,
      `Branch: ${stringValue(output.branch, "detached")}`,
      `State: ${output.dirty === true ? "modified" : "clean"}`,
      stringValue(output.diffStat, "No diff."),
    ].join("\n");
  }
  if (command.kind === "accept") {
    return `Workspace ${command.taskId} accepted on branch ${command.branch}. No commit or push was performed.`;
  }
  if (command.kind === "discard") {
    return `Workspace ${command.taskId} and its uncommitted changes were discarded.`;
  }
  return [
    `Task: ${stringValue(result.taskId)}`,
    `Agent: ${stringValue(result.agentId)}`,
    "",
    outputText(result.output),
  ].join("\n");
}

function outputText(value: unknown): string {
  if (typeof value === "string") return value;
  const output = asRecord(value);
  if (typeof output.output === "string") return output.output;
  if (typeof output.message === "string") return output.message;
  return JSON.stringify(value, null, 2);
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function stringValue(value: unknown, fallback = "unknown"): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}
