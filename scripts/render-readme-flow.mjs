import { createHash } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const diagramsDir = path.join(root, ".github", "diagrams");
const source = path.join(diagramsDir, "readme-flow.mmd");
const config = path.join(diagramsDir, "mermaid-theme.json");
const fingerprintFile = path.join(diagramsDir, "rendered.sha256");

const assetsDir = path.join(root, ".github", "assets");
const temporaryPng = path.join(assetsDir, ".readme-flow.tmp.png");
const outputWebp = path.join(assetsDir, "readme-flow.webp");

const relative = (file) => path.relative(root, file).split(path.sep).join("/");

// Rendering is not reproducible across machines: Mermaid lays the diagram out
// with whatever font the host actually has, and the theme asks for three that
// Linux runners do not ship. Comparing the rendered bytes in CI would therefore
// fail on every run. Fingerprinting the *inputs* catches the failure that
// actually happens — editing the .mmd and forgetting to regenerate — and does
// it identically on every OS, with no browser involved. .gitattributes forces
// LF in every working tree, so these hashes are stable across platforms.
const fingerprint = async () => {
  const entries = [];

  for (const file of [source, config]) {
    const digest = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");

    entries.push(`${digest}  ${relative(file)}`);
  }

  return `${entries.join("\n")}\n`;
};

const expected = await fingerprint();

if (process.argv.includes("--check")) {
  const actual = await readFile(fingerprintFile, "utf8").catch(() => null);

  if (actual !== expected) {
    console.error(
      actual === null
        ? `Missing ${relative(fingerprintFile)}.`
        : `${relative(outputWebp)} is stale: ${relative(source)} or ${relative(config)} changed after it was last rendered.`,
    );
    console.error("Run `npm run docs:diagram` and commit the result.");
    process.exit(1);
  }

  console.log(`${relative(outputWebp)} is up to date with its source.`);
} else {
  const diagramRoot = path.join(root, "scripts", "diagram", "node_modules");
  try {
    await Promise.all([
      access(path.join(diagramRoot, "@mermaid-js", "mermaid-cli")),
      access(path.join(diagramRoot, "sharp")),
    ]);
  } catch {
    console.error("Diagram renderer dependencies are not installed.");
    console.error(
      "Run `npm --prefix scripts/diagram ci` once, then re-run `npm run docs:diagram`.",
    );
    process.exit(1);
  }

  const { renderDiagram } = await import("./diagram/render.mjs");

  await mkdir(assetsDir, { recursive: true });
  await renderDiagram({ source, config, temporaryPng, outputWebp });
  await writeFile(fingerprintFile, expected);

  console.log(`Generated ${relative(outputWebp)}`);
}
