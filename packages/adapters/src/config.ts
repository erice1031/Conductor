import { readFile } from "node:fs/promises";
import { z } from "zod";

const budgetLimitSchema = z
  .object({
    maxExecutions: z.number().int().positive().optional(),
    maxTokens: z.number().int().positive().optional(),
    maxDurationMs: z.number().int().positive().optional(),
  })
  .refine(
    (value) =>
      value.maxExecutions !== undefined ||
      value.maxTokens !== undefined ||
      value.maxDurationMs !== undefined,
    "A budget limit requires at least one bound.",
  );

const configurationSchema = z.object({
  version: z.literal(1),
  databasePath: z.string().min(1).default("./brain/conductor.sqlite"),
  memoryPath: z.string().min(1).default("./brain/memory.sqlite"),
  workspaceRoot: z.string().min(1).default("./workspaces"),
  artifactRoot: z.string().min(1).default("./brain/artifacts"),
  control: z
    .object({
      host: z.string().min(1).default("127.0.0.1"),
      port: z.number().int().min(1).max(65_535).default(4310),
    })
    .default({ host: "127.0.0.1", port: 4310 }),
  codex: z
    .object({
      command: z.string().min(1).default("codex"),
      model: z.string().min(1).optional(),
      sandbox: z.enum(["read-only", "workspace-write"]).default("read-only"),
      timeoutMs: z.number().int().positive().max(900_000).default(300_000),
    })
    .default({
      command: "codex",
      sandbox: "read-only",
      timeoutMs: 300_000,
    }),
  routing: z.object({
    policyVersion: z.string().min(1).default("1"),
    defaultAgentId: z.string().min(1),
    rules: z.array(
      z.object({
        capability: z.string().min(1),
        agentId: z.string().min(1),
        priority: z.number().int(),
      }),
    ),
  }),
  approvals: z.object({
    default: z.enum(["require", "deny"]),
    automaticRiskLevels: z.array(z.enum(["low", "medium", "high", "critical"])),
  }),
  budgets: z
    .object({
      task: budgetLimitSchema.optional(),
      workflow: budgetLimitSchema.optional(),
      agents: z.record(z.string().min(1), budgetLimitSchema).default({}),
      providers: z.record(z.string().min(1), budgetLimitSchema).default({}),
    })
    .default({ agents: {}, providers: {} }),
});

export type ConductorConfiguration = z.infer<typeof configurationSchema>;

export async function loadConfiguration(
  path: string,
): Promise<ConductorConfiguration> {
  const contents = await readFile(path, "utf8");
  return configurationSchema.parse(JSON.parse(contents) as unknown);
}
