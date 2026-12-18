import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// publint and attw read the package; they never load it. A broken exports map,
// a file left out of `files`, or a build that emits something Node refuses to
// parse all pass static analysis and fail on the consumer's first import.
//
// So this packs the tarball once, optionally runs publint and attw against that
// exact archive (--lint), then installs it into a throwaway package and imports
// it *by name*, which resolves through `exports`.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspace = mkdtempSync(path.join(tmpdir(), "wal-smoke-"));
const skipBuild = process.argv.includes("--skip-build");
const lintPackage = process.argv.includes("--lint");

// npm and local .cmd shims cannot be spawned directly on Windows without a shell.
// Going through cmd.exe rather than `shell: true` keeps arguments a real argv:
// concatenating them into a shell string is what DEP0190 warns about.
const windows = process.platform === "win32";
const runTool = (command, args, cwd, stdio = ["ignore", "pipe", "inherit"]) =>
  execFileSync(
    windows ? "cmd.exe" : command,
    windows ? ["/c", command, ...args] : args,
    { cwd, encoding: "utf8", stdio },
  );
const npm = (args, cwd) => runTool("npm", args, cwd).trim();
const localBin = (name) =>
  path.join(".", "node_modules", ".bin", windows ? `${name}.cmd` : name);

try {
  const packArgs = [
    "pack",
    "--silent",
    ...(skipBuild ? ["--ignore-scripts"] : []),
    "--pack-destination",
    workspace,
  ];
  const tarball = npm(packArgs, root).split(/\r?\n/).pop();
  const tarballPath = path.join(workspace, tarball);

  if (lintPackage) {
    runTool(localBin("publint"), ["--strict", tarballPath], root, "inherit");
    runTool(localBin("attw"), [tarballPath], root, "inherit");
  }

  writeFileSync(
    path.join(workspace, "package.json"),
    JSON.stringify({ name: "wal-smoke", version: "0.0.0", private: true }),
  );
  npm(["install", "--silent", "--no-audit", "--no-fund", tarball], workspace);

  const checks = [
    [
      "ESM",
      "module",
      `const { createNoopWal } = await import("process-wal");
       const wal = createNoopWal();
       if (wal.append("x") !== 1) throw new Error("ESM append misbehaved");
       wal.close();`,
    ],
    [
      "CJS",
      "commonjs",
      `const { createNoopWal } = require("process-wal");
       const wal = createNoopWal();
       if (wal.append("x") !== 1) throw new Error("CJS append misbehaved");
       wal.close();`,
    ],
  ];

  for (const [label, type, source] of checks) {
    execFileSync(process.execPath, ["--input-type", type, "-e", source], {
      cwd: workspace,
      stdio: ["ignore", "ignore", "inherit"],
    });
    console.log(`${label}: resolved by name from the packed tarball and ran`);
  }
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
