import { readFile } from "node:fs/promises";
import { z } from "zod";

const configurationSchema = z.object({
  version: z.literal(1),
  databasePath: z.string().min(1).default("./brain/conductor.sqlite"),
  openai: z
    .object({
      model: z.string().min(1).default("gpt-5.6"),
      timeoutMs: z.number().int().positive().max(300_000).default(120_000),
      maxOutputTokens: z.number().int().positive().max(100_000).default(4_000),
    })
    .default({
      model: "gpt-5.6",
      timeoutMs: 120_000,
      maxOutputTokens: 4_000,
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
