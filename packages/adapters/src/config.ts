import { readFile } from "node:fs/promises";
import { z } from "zod";

const configurationSchema = z.object({
  version: z.literal(1),
  databasePath: z.string().min(1).default("./brain/conductor.sqlite"),
  memoryPath: z.string().min(1).default("./brain/memory.sqlite"),
  workspaceRoot: z.string().min(1).default("./workspaces"),
  artifactRoot: z.string().min(1).default("./brain/artifacts"),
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
});

export type ConductorConfiguration = z.infer<typeof configurationSchema>;

export async function loadConfiguration(
  path: string,
): Promise<ConductorConfiguration> {
  const contents = await readFile(path, "utf8");
  return configurationSchema.parse(JSON.parse(contents) as unknown);
}
