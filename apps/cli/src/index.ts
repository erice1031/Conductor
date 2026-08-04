#!/usr/bin/env node

import { parseCommand, usage } from "./commands.js";
import { renderHuman } from "./render.js";
import { runCommand } from "./runtime.js";

try {
  const command = parseCommand(process.argv.slice(2));
  if (command.kind === "help") {
    process.stdout.write(usage);
  } else {
    const result = await runCommand(command);
    process.stdout.write(
      command.json
        ? `${JSON.stringify(result, null, 2)}\n`
        : `${renderHuman(command, result)}\n`,
    );
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Conductor: ${message}\n`);
  process.exitCode = 1;
}
