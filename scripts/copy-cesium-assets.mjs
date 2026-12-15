import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const sourceDir = path.join(rootDir, "node_modules", "cesium", "Build", "Cesium");
const targetDir = path.join(rootDir, "public", "cesium");

const subdirs = ["Assets", "ThirdParty", "Widgets", "Workers"];

if (!fs.existsSync(sourceDir)) {
  console.warn("[copy-cesium-assets] Cesium build directory not found; skipping.");
  process.exit(0);
}

fs.mkdirSync(targetDir, { recursive: true });

for (const subdir of subdirs) {
  const from = path.join(sourceDir, subdir);
  const to = path.join(targetDir, subdir);
  if (!fs.existsSync(from)) continue;
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
}

console.log("[copy-cesium-assets] Copied Cesium static assets to public/cesium.");
