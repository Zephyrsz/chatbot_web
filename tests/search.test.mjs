import assert from "node:assert/strict";
import test from "node:test";
import { parseQueries, runVolcSearch } from "../lib/search.mjs";

test("parseQueries accepts query string, query list, and queries", () => {
  assert.deepEqual(parseQueries('{"query":"天气"}'), ["天气"]);
  assert.deepEqual(parseQueries('{"query":["a","b"]}'), ["a", "b"]);
  assert.deepEqual(parseQueries('{"queries":["c"]}'), ["c"]);
  assert.deepEqual(parseQueries("not-json"), []);
});

test("search without a key or queries returns the python demo strings", async () => {
  assert.equal(await runVolcSearch("", "key"), "volc_search参数解析失败");
  assert.equal(await runVolcSearch('{"query":"天气"}', ""), "volcSearchAPIKey is required for volc_search");
});

test("search aggregates successful results and reports total failure", async () => {
  const ok = await runVolcSearch('{"query":["a","b"]}', "key", async (query) => ({ query }));
  assert.deepEqual(JSON.parse(ok), { results: [{ query: "a" }, { query: "b" }] });

  const one = await runVolcSearch('{"query":"only"}', "key", async () => ({ ok: true }));
  assert.deepEqual(JSON.parse(one), { result: { ok: true } });

  const failed = await runVolcSearch('{"query":"x"}', "key", async () => {
    throw new Error("down");
  });
  assert.equal(failed, "volc_search工具调用失败");
});
