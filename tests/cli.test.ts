import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("race output is identical for the same seed", () => {
  const a = run("race", "--seed", "42", "--lap-chart");
  assert.equal(a.status, 0, a.stderr);
  assert.match(a.stdout, /seed 42/);
  assert.equal(a.stdout, run("race", "--seed", "42", "--lap-chart").stdout);
});

test("json output parses", () => {
  assert.equal(JSON.parse(run("race", "--json").stdout).classification.length, 20);
  assert.equal(JSON.parse(run("montecarlo", "--runs", "5", "--json").stdout).length, 20);
});

test("compare prints one row per strategy", () => {
  const r = run("compare", "--driver", "nor", "--strategy", "S3-H-H@13,33", "--strategy", "S3-H-S@17,37", "--runs", "20");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /reference/);
  assert.match(r.stdout, /S3-H-S@17,37/);
});

test("bad input fails with a message instead of a stack trace", () => {
  for (const args of [["fly"], ["whatif"], ["whatif", "--driver", "XXX"], ["whatif", "--driver", "HAM", "--earlier", "2", "--later", "2"], ["race", "--seed", "1.5"], ["montecarlo", "--runs", "0"], ["compare", "--driver", "NOR"],
    ["compare", "--driver", "XXX", "--strategy", "S-H@20"], ["compare", "--driver", "NOR", "--strategy", "H-H@20"], ["race", "--nope"]]) {
    const r = run(...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.match(r.stderr, /^error: /);
    assert.doesNotMatch(r.stderr, /\n\s+at /);
  }
});
