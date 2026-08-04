import { createHash, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import type {
  ArtifactRegistry,
  ControlActionStore,
  ControlActionType,
  MissionControlQueryStore,
  TaskQueryStore,
  WorkflowStore,
} from "@conductor/contracts";
import { dashboardCss, dashboardHtml, dashboardJs } from "./assets.js";

export interface MissionControlStore
  extends
    TaskQueryStore,
    ArtifactRegistry,
    MissionControlQueryStore,
    ControlActionStore {
  listWorkflows(
    limit: number,
  ): Promise<Awaited<ReturnType<WorkflowStore["listWorkflows"]>>>;
  getWorkflow(id: string): ReturnType<WorkflowStore["getWorkflow"]>;
}

export interface MissionControlOptions {
  readonly host?: string;
  readonly port?: number;
  readonly token: string;
  readonly store: MissionControlStore;
}

export class MissionControlServer {
  readonly #host: string;
  readonly #port: number;
  readonly #tokenDigest: Buffer;
  readonly #store: MissionControlStore;
  readonly #server: Server;

  constructor(options: MissionControlOptions) {
    if (Buffer.byteLength(options.token, "utf8") < 32) {
      throw new Error("Mission Control token must contain at least 32 bytes.");
    }
    this.#host = options.host ?? "127.0.0.1";
    if (!["127.0.0.1", "::1", "localhost"].includes(this.#host)) {
      throw new Error(
        "Mission Control must bind to a loopback host in this release.",
      );
    }
    this.#port = options.port ?? 4310;
    this.#tokenDigest = digest(options.token);
    this.#store = options.store;
    this.#server = createServer((request, response) => {
      void this.#handle(request, response);
    });
  }

  async start(): Promise<{ readonly host: string; readonly port: number }> {
    await new Promise<void>((resolve, reject) => {
      this.#server.once("error", reject);
      this.#server.listen(this.#port, this.#host, () => {
        this.#server.off("error", reject);
        resolve();
      });
    });
    const address = this.#server.address() as AddressInfo;
    return { host: this.#host, port: address.port };
  }

  async close(): Promise<void> {
    if (!this.#server.listening) return;
    await new Promise<void>((resolve, reject) => {
      this.#server.close((error) =>
        error === undefined ? resolve() : reject(error),
      );
    });
  }

  async #handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    setSecurityHeaders(response);
    const method = request.method ?? "GET";
    const url = new URL(request.url ?? "/", "http://localhost");
    if (method === "GET" && url.pathname === "/")
      return send(response, 200, "text/html; charset=utf-8", dashboardHtml);
    if (method === "GET" && url.pathname === "/styles.css")
      return send(response, 200, "text/css; charset=utf-8", dashboardCss);
    if (method === "GET" && url.pathname === "/app.js")
      return send(response, 200, "text/javascript; charset=utf-8", dashboardJs);
    if (!this.#authorized(request.headers.authorization)) {
      response.setHeader(
        "WWW-Authenticate",
        'Bearer realm="Conductor Mission Control"',
      );
      return json(response, 401, { error: "Authentication required." });
    }
    try {
      if (method === "POST" && url.pathname === "/api/actions") {
        const body = await readJsonBody(request);
        const type = body.type;
        const targetId = body.targetId;
        if (!isControlActionType(type) || typeof targetId !== "string") {
          throw new Error("Action type and targetId are required.");
        }
        return json(
          response,
          201,
          await this.#store.proposeControlAction(
            type,
            targetId,
            "mission-control:local-operator",
          ),
        );
      }
      const actionConfirmation = /^\/api\/actions\/([^/]+)\/confirm$/.exec(
        url.pathname,
      );
      if (method === "POST" && actionConfirmation?.[1] !== undefined) {
        const id = decodeURIComponent(actionConfirmation[1]);
        if (id.length === 0 || id.includes("/")) {
          throw new Error("Control action ID is invalid.");
        }
        const body = await readJsonBody(request);
        if (typeof body.confirmationPhrase !== "string") {
          throw new Error("confirmationPhrase is required.");
        }
        return json(
          response,
          200,
          await this.#store.confirmControlAction(id, body.confirmationPhrase),
        );
      }
      if (method !== "GET") {
        response.setHeader("Allow", "GET, POST");
        return json(response, 405, { error: "Method not allowed." });
      }
      if (url.pathname === "/api/health")
        return json(response, 200, { status: "ok" });
      if (url.pathname === "/api/tasks") {
        return json(response, 200, await this.#store.listTasks(limit(url)));
      }
      if (url.pathname === "/api/workflows") {
        return json(response, 200, await this.#store.listWorkflows(limit(url)));
      }
      if (url.pathname === "/api/approvals") {
        return json(
          response,
          200,
          await this.#store.listPendingApprovals(limit(url)),
        );
      }
      if (url.pathname === "/api/artifacts") {
        return json(response, 200, await this.#store.listArtifacts(limit(url)));
      }
      if (url.pathname === "/api/agents") {
        return json(
          response,
          200,
          await this.#store.listAgentHealth(limit(url)),
        );
      }
      if (url.pathname === "/api/notifications") {
        return json(
          response,
          200,
          await this.#store.listNotifications(limit(url)),
        );
      }
      if (url.pathname === "/api/provider-scorecards") {
        return json(
          response,
          200,
          await this.#store.listProviderScorecards(limit(url)),
        );
      }
      if (url.pathname === "/api/routing-recommendations") {
        return json(
          response,
          200,
          await this.#store.listRoutingRecommendations(limit(url)),
        );
      }
      if (url.pathname === "/api/routing-policies") {
        return json(
          response,
          200,
          await this.#store.listRoutingPolicyVersions(limit(url)),
        );
      }
      const taskId = routeId(url.pathname, "/api/tasks/");
      if (taskId !== undefined) {
        const details = await this.#store.getTaskDetails(taskId);
        return details === undefined
          ? json(response, 404, { error: `Task not found: ${taskId}` })
          : json(response, 200, details);
      }
      const workflowId = routeId(url.pathname, "/api/workflows/");
      if (workflowId !== undefined) {
        const workflow = await this.#store.getWorkflow(workflowId);
        return workflow === undefined
          ? json(response, 404, { error: `Workflow not found: ${workflowId}` })
          : json(response, 200, workflow);
      }
      return json(response, 404, { error: "Not found." });
    } catch (error) {
      return json(response, 400, {
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  #authorized(header: string | undefined): boolean {
    if (header === undefined || !header.startsWith("Bearer ")) return false;
    return timingSafeEqual(digest(header.slice(7)), this.#tokenDigest);
  }
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function limit(url: URL): number {
  const value = url.searchParams.get("limit");
  if (value === null) return 50;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
    throw new Error("Limit must be an integer between 1 and 200.");
  }
  return parsed;
}

function routeId(pathname: string, prefix: string): string | undefined {
  if (!pathname.startsWith(prefix)) return undefined;
  const encoded = pathname.slice(prefix.length);
  if (encoded.length === 0 || encoded.includes("/")) return undefined;
  return decodeURIComponent(encoded);
}

function isControlActionType(value: unknown): value is ControlActionType {
  return (
    value === "task_cancel" ||
    value === "task_retry" ||
    value === "task_replay" ||
    value === "routing_policy_stage" ||
    value === "routing_policy_activate" ||
    value === "routing_policy_rollback" ||
    value === "workflow_pause" ||
    value === "workflow_resume"
  );
}

async function readJsonBody(
  request: IncomingMessage,
): Promise<Record<string, unknown>> {
  if (request.headers["content-type"] !== "application/json") {
    throw new Error("Content-Type must be application/json.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    if (typeof chunk !== "string" && !(chunk instanceof Uint8Array)) {
      throw new Error("Request body contains unsupported data.");
    }
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > 8_192) throw new Error("Request body exceeds 8192 bytes.");
    chunks.push(buffer);
  }
  const value = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Request body must be a JSON object.");
  }
  return value as Record<string, unknown>;
}

function setSecurityHeaders(response: ServerResponse): void {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
}

function send(
  response: ServerResponse,
  status: number,
  contentType: string,
  body: string,
): void {
  response.statusCode = status;
  response.setHeader("Content-Type", contentType);
  response.end(body);
}

function json(response: ServerResponse, status: number, value: unknown): void {
  send(
    response,
    status,
    "application/json; charset=utf-8",
    JSON.stringify(value),
  );
}
