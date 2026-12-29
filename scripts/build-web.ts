/**
 * Builds the browser demo into dist/. Node strips the TypeScript types and the
 * JSON files become modules, so no bundler is needed.
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const root = new URL("../", import.meta.url);
const dist = new URL("dist/", root);
rmSync(dist, { recursive: true, force: true });

const done = new Set<string>();
/** Writes one module and everything it imports, keeping the folder layout. */
function emit(path: string): void {
  if (done.has(path)) return;
  done.add(path);
  const source = readFileSync(new URL(path, root), "utf8");
  const out = new URL(`js/${path.replace(/\.ts$/, ".js").replace(/\.json$/, ".json.js")}`, dist);
  mkdirSync(new URL("./", out), { recursive: true });
  if (path.endsWith(".json")) {
    writeFileSync(out, `export default ${JSON.stringify(JSON.parse(source))};\n`);
    return;
  }
  const code = stripTypeScriptTypes(source).replace(/from "(\.[^"]+)\.(ts|json)"( with \{ type: "json" \})?/g, (_, name: string, ext: string) => {
    emit(new URL(`${name}.${ext}`, new URL(path, "file:///")).pathname.slice(1));
    return `from "${name}.${ext === "ts" ? "js" : "json.js"}"`;
  });
  if (/from "node:/.test(code)) throw new Error(`${path} imports a Node module and cannot run in the browser`);
  writeFileSync(out, code);
}

emit("web/app.ts");
for (const file of ["index.html", "style.css"]) copyFileSync(new URL(`web/${file}`, root), new URL(file, dist));
console.log(`dist/: ${done.size} modules`);
