import { SqliteStore, loadConfiguration } from "@conductor/adapters";
import { MissionControlServer } from "./server.js";

const configPath =
  process.env.CONDUCTOR_CONFIG_PATH ?? "./config/conductor.example.json";
const token = process.env.CONDUCTOR_CONTROL_TOKEN;
if (token === undefined) {
  throw new Error("CONDUCTOR_CONTROL_TOKEN is required.");
}
const configuration = await loadConfiguration(configPath);
const store = new SqliteStore(configuration.databasePath);
const server = new MissionControlServer({
  host: configuration.control.host,
  port: configuration.control.port,
  token,
  store,
});
const address = await server.start();
process.stdout.write(
  `Conductor Mission Control listening on http://${address.host}:${address.port}\n`,
);

async function shutdown(): Promise<void> {
  await server.close();
  store.close();
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
