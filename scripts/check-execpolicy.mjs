import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import process from "node:process";

const rules = resolve(".codex/rules/conductor.rules");
const cases = [
  { command: ["git", "add", "README.md"], expected: undefined },
  { command: ["git", "commit", "-m", "change"], expected: undefined },
  { command: ["git", "push", "origin", "main"], expected: "forbidden" },
  { command: ["docker", "compose", "up", "-d"], expected: "forbidden" },
  { command: ["kubectl", "apply", "-f", "app.yaml"], expected: "forbidden" },
  { command: ["curl", "https://example.com"], expected: "forbidden" },
  { command: ["npm", "publish"], expected: "forbidden" },
  { command: ["git", "status", "--short"], expected: undefined },
  { command: ["git", "diff", "--stat"], expected: undefined },
  { command: ["npm", "test"], expected: undefined },
  { command: ["npm", "run", "build"], expected: undefined },
];

for (const testCase of cases) {
  const output = execFileSync(
    "codex",
    ["execpolicy", "check", "--rules", rules, "--", ...testCase.command],
    { encoding: "utf8" },
  );
  const result = JSON.parse(output);
  if (result.decision !== testCase.expected) {
    throw new Error(
      `Policy mismatch for '${testCase.command.join(" ")}': expected ${String(testCase.expected)}, received ${String(result.decision)}`,
    );
  }
}

process.stdout.write(
  `Validated ${cases.length} Codex execution-policy cases.\n`,
);
