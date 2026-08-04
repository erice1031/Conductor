import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  ArtifactRegistry,
  MissionControlQueryStore,
  TaskQueryStore,
  WorkflowStore,
} from "@conductor/contracts";
import { dashboardCss, dashboardHtml, dashboardJs } from "./assets.js";

export interface MissionControlStore
  extends TaskQueryStore, ArtifactRegistry, MissionControlQueryStore {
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
      void this.#handle(
        request.method ?? "GET",
        request.url ?? "/",
        request.headers.authorization,
        response,
      );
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
    method: string,
    rawUrl: string,
    authorization: string | undefined,
    response: ServerResponse,
  ): Promise<void> {
    setSecurityHeaders(response);
    const url = new URL(rawUrl, "http://localhost");
    if (method !== "GET") {
      response.setHeader("Allow", "GET");
      return json(response, 405, { error: "Method not allowed." });
    }
    if (url.pathname === "/")
      return send(response, 200, "text/html; charset=utf-8", dashboardHtml);
    if (url.pathname === "/styles.css")
      return send(response, 200, "text/css; charset=utf-8", dashboardCss);
    if (url.pathname === "/app.js")
      return send(response, 200, "text/javascript; charset=utf-8", dashboardJs);
    if (!this.#authorized(authorization)) {
      response.setHeader(
        "WWW-Authenticate",
        'Bearer realm="Conductor Mission Control"',
      );
      return json(response, 401, { error: "Authentication required." });
    }
    try {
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
