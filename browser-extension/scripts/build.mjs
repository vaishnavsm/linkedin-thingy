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
const backendOrigin = process.env.EXTENSION_BACKEND_ORIGIN ?? "http://localhost:3000";
const firefoxId = process.env.EXTENSION_FIREFOX_ID ?? "linkedin-label@example.com";

await rm(distDir, { recursive: true, force: true });
await mkdir(distDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(rootDir, "src", "popup.ts")],
  outfile: path.join(distDir, "popup.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120", "firefox120"],
  sourcemap: true,
});

await copyFile(path.join(publicDir, "popup.html"), path.join(distDir, "popup.html"));
await copyFile(path.join(publicDir, "popup.css"), path.join(distDir, "popup.css"));

const manifest = {
  manifest_version: 3,
  name: "LinkedIn Label",
  version: packageJson.version,
  description: "Minimal auth client for the LinkedIn Label backend.",
  action: {
    default_title: "LinkedIn Label",
    default_popup: "popup.html",
  },
  permissions: ["storage"],
  host_permissions: [`${backendOrigin}/*`],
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
