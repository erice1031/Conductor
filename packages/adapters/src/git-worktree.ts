import { execFile } from "node:child_process";
import { mkdir, realpath } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import type { WorkspaceProvider } from "@conductor/contracts";

const executeFile = promisify(execFile);

export class GitWorktreeWorkspaceProvider implements WorkspaceProvider {
  readonly #repositoryRoot: string;
  readonly #workspaceRoot: string;

  constructor(repositoryRoot: string, workspaceRoot: string) {
    this.#repositoryRoot = resolve(repositoryRoot);
    this.#workspaceRoot = resolve(workspaceRoot);
  }

  async create(taskId: string): Promise<string> {
    assertSafeTaskId(taskId);
    await mkdir(this.#workspaceRoot, { recursive: true });
    const root = await realpath(this.#workspaceRoot);
    const target = join(root, taskId);
    assertContained(root, target);
    await executeFile("git", ["worktree", "add", "--detach", target, "HEAD"], {
      cwd: this.#repositoryRoot,
    });
    return target;
  }

  async dispose(taskId: string): Promise<void> {
    assertSafeTaskId(taskId);
    const root = await realpath(this.#workspaceRoot);
    const target = join(root, taskId);
    assertContained(root, target);
    await executeFile("git", ["worktree", "remove", target], {
      cwd: this.#repositoryRoot,
    });
  }

  async open(taskId: string): Promise<string> {
    assertSafeTaskId(taskId);
    const root = await realpath(this.#workspaceRoot);
    const target = await realpath(join(root, taskId));
    assertContained(root, target);
    const { stdout } = await executeFile(
      "git",
      ["rev-parse", "--is-inside-work-tree"],
      { cwd: target },
    );
    if (stdout.trim() !== "true") {
      throw new Error(`Workspace is not a Git worktree: ${target}`);
    }
    return target;
  }

  async list(): Promise<readonly WorkspaceSummary[]> {
    const root = await realpath(this.#workspaceRoot);
    const { stdout } = await executeFile(
      "git",
      ["worktree", "list", "--porcelain"],
      { cwd: this.#repositoryRoot },
    );
    const paths = stdout
      .split("\n")
      .filter((line) => line.startsWith("worktree "))
      .map((line) => line.slice("worktree ".length))
      .filter((path) => {
        const candidate = relative(root, resolve(path));
        return candidate !== "" && !candidate.startsWith("..");
      });
    return await Promise.all(
      paths.map(async (path) => ({
        taskId: path.split("/").at(-1) ?? path,
        ...(await this.inspectPath(path)),
      })),
    );
  }

  async inspect(taskId: string): Promise<WorkspaceInspection> {
    return await this.inspectPath(await this.open(taskId));
  }

  async accept(taskId: string, branch: string): Promise<WorkspaceInspection> {
    const target = await this.open(taskId);
    await executeFile("git", ["check-ref-format", "--branch", branch], {
      cwd: this.#repositoryRoot,
    });
    await executeFile("git", ["switch", "-c", branch], { cwd: target });
    return await this.inspectPath(target);
  }

  async discard(taskId: string): Promise<{ readonly discarded: true }> {
    const target = await this.open(taskId);
    await executeFile("git", ["worktree", "remove", "--force", target], {
      cwd: this.#repositoryRoot,
    });
    return { discarded: true };
  }

  private async inspectPath(path: string): Promise<WorkspaceInspection> {
    const [{ stdout: status }, { stdout: diffStat }, { stdout: branch }] =
      await Promise.all([
        executeFile("git", ["status", "--short"], { cwd: path }),
        executeFile("git", ["diff", "--stat"], { cwd: path }),
        executeFile("git", ["branch", "--show-current"], { cwd: path }),
      ]);
    return {
      path,
      branch: branch.trim() || null,
      dirty: status.trim().length > 0,
      status: status.trim(),
      diffStat: diffStat.trim(),
    };
  }
}

export interface WorkspaceInspection {
  readonly path: string;
  readonly branch: string | null;
  readonly dirty: boolean;
  readonly status: string;
  readonly diffStat: string;
}

export interface WorkspaceSummary extends WorkspaceInspection {
  readonly taskId: string;
}

function assertSafeTaskId(taskId: string): void {
  if (!/^[a-zA-Z0-9-]+$/.test(taskId)) {
    throw new Error(`Unsafe task identifier: ${taskId}`);
  }
}

function assertContained(root: string, target: string): void {
  const path = relative(root, resolve(target));
  if (path.startsWith("..") || path === "" || dirname(path) === "..") {
    throw new Error("Workspace target escapes or equals the workspace root.");
  }
}
