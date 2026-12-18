import { readFile, rm } from "node:fs/promises";
import { run } from "@mermaid-js/mermaid-cli";
import sharp from "sharp";

// Isolated under scripts/diagram/ so root installs and CI stay free of
// Puppeteer and sharp unless someone explicitly regenerates the diagram.
export async function renderDiagram({
  source,
  config,
  temporaryPng,
  outputWebp,
}) {
  const mermaidConfig = JSON.parse(await readFile(config, "utf8"));

  try {
    // mermaid-cli's `mmdc` entry point is a .cmd shim on Windows, and Node
    // refuses to spawn one without a shell: ".bat and .cmd files are not
    // executable on their own without a terminal, and therefore cannot be
    // launched using child_process.execFile()". Calling the package's own
    // run() sidesteps the shim, so this behaves the same on a Windows box as
    // on a Linux runner.
    await run(source, temporaryPng, {
      quiet: true,
      outputFormat: "png",
      // Chromium's sandbox cannot start under the unprivileged containers CI
      // runs in. The input is a trusted file from this repository, so dropping
      // the sandbox costs nothing here and keeps one render path everywhere.
      puppeteerConfig: { args: ["--no-sandbox", "--disable-setuid-sandbox"] },
      parseMMDOptions: {
        mermaidConfig,
        backgroundColor: "#090B10",
        // Mirrors `mmdc --width 1600 --scale 2`: the viewport is what the page
        // is captured at, and the device pixel ratio is what makes it sharp.
        viewport: { width: 1600, height: 600, deviceScaleFactor: 2 },
      },
    });

    await sharp(temporaryPng)
      .webp({ quality: 92, effort: 6, smartSubsample: true })
      .toFile(outputWebp);
  } finally {
    await rm(temporaryPng, { force: true });
  }
}
