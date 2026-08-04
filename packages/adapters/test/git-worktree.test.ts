import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GitWorktreeWorkspaceProvider } from "../src/git-worktree.js";

describe("GitWorktreeWorkspaceProvider", () => {
  it("creates an isolated detached worktree and removes it explicitly", async () => {
    const root = mkdtempSync(join(tmpdir(), "conductor-repo-"));
    const repository = join(root, "repository");
    const workspaces = join(root, "workspaces");
    execFileSync("git", ["init", "-b", "main", repository]);
    writeFileSync(join(repository, "README.md"), "original\n");
    execFileSync("git", ["add", "README.md"], { cwd: repository });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Conductor Test",
        "-c",
        "user.email=test@conductor.invalid",
        "commit",
        "-m",
        "initial",
      ],
      { cwd: repository },
    );
    const provider = new GitWorktreeWorkspaceProvider(repository, workspaces);

    const workspace = await provider.create("task-123");
    writeFileSync(join(workspace, "README.md"), "isolated\n");

    expect(readFileSync(join(repository, "README.md"), "utf8")).toBe(
      "original\n",
    );
    expect(
      execFileSync("git", ["branch", "--show-current"], {
        cwd: workspace,
        encoding: "utf8",
      }).trim(),
    ).toBe("");

    await expect(provider.dispose("task-123")).rejects.toThrow(
      "contains modified or untracked files",
    );
    writeFileSync(join(workspace, "README.md"), "original\n");
    await provider.dispose("task-123");
    expect(() =>
      execFileSync("git", ["-C", workspace, "status"], { stdio: "ignore" }),
    ).toThrow();
  });

  it("rejects identifiers that could escape the workspace root", async () => {
    const provider = new GitWorktreeWorkspaceProvider(".", "./workspaces");

    await expect(provider.create("../escape")).rejects.toThrow(
      "Unsafe task identifier",
    );
  });
});
