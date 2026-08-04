import type { CliCommand } from "./commands.js";

export function renderHuman(command: CliCommand, value: unknown): string {
  const root = asRecord(value);
  if (command.kind === "run") {
    const workflow = asRecord(root.workflow);
    const builderTask = asRecord(workflow.builderTask);
    const review = asRecord(workflow.reviewExecution);
    const graph = asRecord(workflow.workflow);
    const evidence = asRecord(root.evidence);
    const id = stringValue(builderTask.id);
    return [
      "Build and review complete.",
      `Workspace: ${id}`,
      ...(Object.keys(graph).length === 0
        ? []
        : [
            `Workflow: ${stringValue(graph.id)}`,
            `Workflow status: ${stringValue(graph.status)}`,
          ]),
      "",
      "Review:",
      outputText(review.output),
      "",
      "No branch or deletion action was taken.",
      `Evidence: ${stringValue(evidence.uri)}`,
      `SHA-256: ${stringValue(evidence.sha256)}`,
      `Inspect: conductor inspect ${id}`,
    ].join("\n");
  }
  if (command.kind === "cancel") {
    const cancellation = asRecord(root.cancellation);
    const status = stringValue(cancellation.status);
    return status === "cancelled"
      ? `Task ${command.taskId} is cancelled.`
      : `Cancellation requested for task ${command.taskId}. The running agent has not been forcibly terminated.`;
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
  if (command.kind === "tasks") {
    const items = Array.isArray(result.output) ? result.output : [];
    if (items.length === 0) return "No tasks recorded.";
    return items
      .map((item) => {
        const task = asRecord(item);
        return [
          stringValue(task.id),
          stringValue(task.status),
          stringValue(task.capability),
          stringValue(task.createdAt),
          `  ${stringValue(task.goal)}`,
        ].join("  ");
      })
      .join("\n");
  }
  if (command.kind === "show") {
    const details = asRecord(result.output);
    const task = asRecord(details.task);
    const execution = asRecord(details.execution);
    const audit = Array.isArray(details.audit) ? details.audit : [];
    const spans = Array.isArray(details.spans) ? details.spans : [];
    const budgetCharges = Array.isArray(details.budgetCharges)
      ? details.budgetCharges
      : [];
    const metrics = asRecord(details.metrics);
    const lines = [
      `Task: ${stringValue(task.id)}`,
      `Status: ${stringValue(task.status)}`,
      `Capability: ${stringValue(task.capability)}`,
      `Risk: ${stringValue(task.risk)}`,
      `Created: ${stringValue(task.createdAt)}`,
      `Goal: ${stringValue(task.goal)}`,
    ];
    if (Object.keys(execution).length > 0) {
      lines.push(
        `Agent: ${stringValue(execution.agentId)}`,
        `Started: ${stringValue(execution.startedAt)}`,
        `Completed: ${stringValue(execution.completedAt)}`,
        "",
        "Result:",
        outputText(execution.output),
      );
    }
    if (Object.keys(metrics).length > 0) {
      const usage = asRecord(metrics.usage);
      lines.push(
        "",
        "Metrics:",
        `  Outcome: ${stringValue(metrics.outcome)}`,
        `  Latency: ${numberValue(metrics.latencyMs)} ms`,
      );
      if (Object.keys(usage).length > 0) {
        lines.push(
          `  Tokens: ${numberValue(usage.totalTokens)} total (${numberValue(usage.inputTokens)} input, ${numberValue(usage.outputTokens)} output)`,
        );
      }
      lines.push(
        metrics.costStatus === "estimated"
          ? `  Estimated cost: $${numberValue(metrics.estimatedCostUsd).toFixed(6)}`
          : `  Estimated cost: unavailable (${stringValue(metrics.costReason)})`,
      );
    }
    if (budgetCharges.length > 0) {
      lines.push(
        "",
        "Budgets:",
        ...budgetCharges.map((item) => {
          const charge = asRecord(item);
          const limit = asRecord(charge.limit);
          return `  ${stringValue(charge.kind)}/${stringValue(charge.scopeId)}: ${numberValue(charge.executions)} execution, ${numberValue(charge.tokens)} tokens, ${numberValue(charge.durationMs)} ms (limits: ${numberValue(limit.maxExecutions, 0) || "-"} executions, ${numberValue(limit.maxTokens, 0) || "-"} tokens, ${numberValue(limit.maxDurationMs, 0) || "-"} ms)`;
        }),
      );
    }
    lines.push("", "Trace:");
    if (spans.length === 0) {
      lines.push("  No spans.");
    } else {
      const first = asRecord(spans[0]);
      lines.push(`  Trace ID: ${stringValue(first.traceId)}`);
      lines.push(
        ...spans.map((item) => {
          const span = asRecord(item);
          return `  ${stringValue(span.status)}  ${stringValue(span.name)}  ${stringValue(span.spanId)}`;
        }),
      );
    }
    lines.push("", "Audit:");
    if (audit.length === 0) {
      lines.push("  No audit events.");
    } else {
      lines.push(
        ...audit.map((item) => {
          const event = asRecord(item);
          return `  ${stringValue(event.occurredAt)}  ${stringValue(event.type)}`;
        }),
      );
    }
    return lines.join("\n");
  }
  if (command.kind === "workflow" || command.kind === "reconcile-workflow") {
    const workflow = asRecord(result.output);
    const steps = Array.isArray(workflow.steps) ? workflow.steps : [];
    return [
      `Workflow: ${stringValue(workflow.id)}`,
      `Name: ${stringValue(workflow.name)}`,
      `Status: ${stringValue(workflow.status)}`,
      ...steps.map((item) => {
        const step = asRecord(item);
        const dependencies = Array.isArray(step.dependsOn)
          ? step.dependsOn.join(",")
          : "";
        const lease =
          typeof step.leaseOwner === "string"
            ? `  lease=${step.leaseOwner}@${stringValue(step.leaseExpiresAt)}`
            : "";
        return `${stringValue(step.status)}  ${stringValue(step.key)}  ${stringValue(step.access)}/${stringValue(step.concurrencyKey)}  task=${stringValue(step.taskId)}  attempt=${numberValue(step.attempt)}/${numberValue(step.maxAttempts)}  depends=${dependencies || "-"}${lease}`;
      }),
    ].join("\n");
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
  if (command.kind === "propose-pr") {
    const proposal = asRecord(result.output);
    const evidence = asRecord(proposal.evidence);
    return [
      "Draft pull-request proposal approved.",
      `Title: ${stringValue(proposal.title)}`,
      `Base: ${stringValue(proposal.baseBranch)}`,
      `Head: ${stringValue(proposal.headBranch)}`,
      `Evidence: ${stringValue(evidence.uri)}`,
      `SHA-256: ${stringValue(evidence.sha256)}`,
      "",
      "No pull request was created or published.",
    ].join("\n");
  }
  if (command.kind === "remember" || command.kind === "decide") {
    const entry = asRecord(result.output);
    return [
      `Memory: ${stringValue(entry.id)}`,
      `SHA-256: ${stringValue(entry.contentSha256)}`,
      `Source: ${command.kind === "remember" ? command.source : command.sourceUri}`,
      command.kind === "decide"
        ? "Approved decision stored with provenance."
        : "Knowledge stored with provenance.",
    ].join("\n");
  }
  if (command.kind === "recall") {
    const matches = Array.isArray(result.output) ? result.output : [];
    if (matches.length === 0) return "No matching shared memory.";
    return matches
      .map((match) => {
        const result_ = asRecord(match);
        const entry = asRecord(result_.entry);
        const provenance = asRecord(entry.provenance);
        return [
          `${numberValue(result_.score).toFixed(2)}  ${stringValue(entry.id)}  ${stringValue(provenance.source)}`,
          `  ${stringValue(entry.content)}`,
        ].join("\n");
      })
      .join("\n");
  }
  if (command.kind === "redact-memory" || command.kind === "delete-memory") {
    const receipt = asRecord(result.output);
    return [
      `Memory ${stringValue(receipt.entryId)} ${stringValue(receipt.action)}.`,
      `Prior SHA-256: ${stringValue(receipt.priorContentSha256)}`,
      `Reason: ${stringValue(receipt.reason)}`,
      `Occurred: ${stringValue(receipt.occurredAt)}`,
    ].join("\n");
  }
  if (command.kind === "prune-memory") {
    const receipts = Array.isArray(result.output) ? result.output : [];
    return `Deleted ${receipts.length} expired ${receipts.length === 1 ? "memory" : "memories"}.`;
  }
  if (command.kind === "memory-conflicts") {
    const conflicts = Array.isArray(result.output) ? result.output : [];
    if (conflicts.length === 0) return "No memory conflicts found.";
    return conflicts
      .map((item) => {
        const conflict = asRecord(item);
        const entries = Array.isArray(conflict.entries) ? conflict.entries : [];
        return `${stringValue(conflict.sourceUri)}  ${entries.length} differing entries`;
      })
      .join("\n");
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

function numberValue(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
