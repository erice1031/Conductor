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
