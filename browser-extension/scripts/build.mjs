import { mkdir, readFile, rm, writeFile, copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import esbuild from "esbuild";

const rootDir = path.dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const distDir = path.join(rootDir, "dist");
const publicDir = path.join(rootDir, "public");

dotenv.config({ path: path.join(rootDir, ".env") });

const packageJson = JSON.parse(await readFile(path.join(rootDir, "package.json"), "utf8"));
const firefoxId = process.env.EXTENSION_FIREFOX_ID ?? "linkedin-label@example.com";

await rm(distDir, { recursive: true, force: true });
await mkdir(distDir, { recursive: true });

await esbuild.build({
  entryPoints: {
    background: path.join(rootDir, "src", "background.ts"),
    popup: path.join(rootDir, "src", "popup.ts"),
    content: path.join(rootDir, "src", "content.ts"),
  },
  outdir: distDir,
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120", "firefox120"],
  sourcemap: true,
});

await copyFile(path.join(publicDir, "popup.html"), path.join(distDir, "popup.html"));
await copyFile(path.join(publicDir, "popup.css"), path.join(distDir, "popup.css"));
await copyFile(path.join(publicDir, "content.css"), path.join(distDir, "content.css"));

const manifest = {
  manifest_version: 3,
  name: "LinkedIn Label",
  version: packageJson.version,
  description: "Adds locally stored badge chips to LinkedIn chat conversations.",
  action: {
    default_title: "LinkedIn Label",
    default_popup: "popup.html",
  },
  background: {
    scripts: ["background.js"],
    service_worker: "background.js",
  },
  permissions: ["storage"],
  host_permissions: ["https://www.linkedin.com/*"],
  content_scripts: [
    {
      matches: ["https://www.linkedin.com/*"],
      js: ["content.js"],
      css: ["content.css"],
      run_at: "document_idle",
    },
  ],
  browser_specific_settings: {
    gecko: {
      id: firefoxId,
    },
  },
};

await writeFile(
  path.join(distDir, "manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
  "utf8",
);
