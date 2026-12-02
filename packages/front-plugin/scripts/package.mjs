import { cp, mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const dist = join(root, "dist");
const app = join(root, "app");
const out = join(dist, "overturn-front-plugin.zip");

await mkdir(dist, { recursive: true });
await cp(app, dist, { recursive: true });
await stat(join(dist, "main.js"));
execSync(`cd ${dist} && zip -r ${out} . -x "*.DS_Store"`, { stdio: "inherit" });
console.log(`Packed: ${out}`);
