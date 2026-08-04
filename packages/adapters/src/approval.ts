import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import type {
  ApprovalDecision,
  ApprovalProvider,
  ApprovalRequest,
} from "@conductor/contracts";

export class InteractiveApprovalProvider implements ApprovalProvider {
  async request(request: ApprovalRequest): Promise<ApprovalDecision> {
    if (!stdin.isTTY || !stdout.isTTY) {
      return this.#decision(false, "No interactive terminal is available.");
    }
    const prompt = [
      `Task: ${request.taskId}`,
      `Risk: ${request.risk}`,
      `Action: ${request.summary}`,
      "Approve this exact action? [y/N] ",
    ].join("\n");
    const terminal = createInterface({ input: stdin, output: stdout });
    try {
      const answer = (await terminal.question(prompt)).trim().toLowerCase();
      return this.#decision(
        answer === "y" || answer === "yes",
        "Interactive operator decision.",
      );
    } finally {
      terminal.close();
    }
  }

  #decision(approved: boolean, reason: string): ApprovalDecision {
    return {
      approved,
      decidedBy: approved ? "operator:interactive" : "policy:fail-closed",
      reason,
      decidedAt: new Date().toISOString(),
    };
  }
}
