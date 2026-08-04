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
    expect(await provider.open("task-123")).toBe(workspace);
    writeFileSync(join(workspace, "README.md"), "isolated\n");
    expect((await provider.inspect("task-123")).dirty).toBe(true);
    expect((await provider.list()).map((item) => item.taskId)).toContain(
      "task-123",
    );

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
    expect(
      (await provider.accept("task-123", "conductor/accepted")).branch,
    ).toBe("conductor/accepted");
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

  it("rejects review lookup when the worktree does not exist", async () => {
    const root = mkdtempSync(join(tmpdir(), "conductor-missing-"));
    const provider = new GitWorktreeWorkspaceProvider(root, join(root, "work"));

    await expect(provider.open("missing-task")).rejects.toThrow();
  });

  it("force-discards an explicitly selected modified worktree", async () => {
    const root = mkdtempSync(join(tmpdir(), "conductor-discard-"));
    const repository = join(root, "repository");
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
    const provider = new GitWorktreeWorkspaceProvider(
      repository,
      join(root, "workspaces"),
    );
    const workspace = await provider.create("discard-task");
    writeFileSync(join(workspace, "README.md"), "discard me\n");

    await expect(provider.discard("discard-task")).resolves.toEqual({
      discarded: true,
    });
    await expect(provider.open("discard-task")).rejects.toThrow();
  });
});
