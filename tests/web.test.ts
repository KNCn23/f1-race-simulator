import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { bahrain2024, bahrain2024Laps } from "../src/scenarios.ts";
import { shiftStop, whatIf } from "../src/whatif.ts";

test("the browser build gives the same answer as the source", async () => {
  const build = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/build-web.ts", import.meta.url))], { encoding: "utf8" });
  assert.equal(build.status, 0, build.stderr);
  const load = (name: string) => import(new URL(`../dist/js/src/${name}.js`, import.meta.url).href);
  const web = { ...(await load("scenarios")), ...(await load("whatif")) };
  const { strategy } = bahrain2024.entries.find((e) => e.driver === "HAM")!;
  const alt = shiftStop(strategy, 2, -2);
  assert.deepEqual(
    web.whatIf(web.bahrain2024Laps(), 57, web.bahrain2024.params, "HAM", strategy, alt, 50, 1),
    whatIf(bahrain2024Laps(), 57, bahrain2024.params, "HAM", strategy, alt, 50, 1),
  );
});
