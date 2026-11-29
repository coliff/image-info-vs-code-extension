"use strict";

const assert = require("node:assert/strict");
const { describe, it } = require("node:test");

const { ImageInfoCache } = require("../src/infoCache");

function stats(size, mtimeMs = 1, ctimeMs = 1) {
  return { ctimeMs, mtimeMs, size };
}

describe("ImageInfoCache", () => {
  it("returns cached info while the file is unchanged", () => {
    const cache = new ImageInfoCache();
    const info = { format: "png" };
    cache.set("a", stats(10), info);
    assert.equal(cache.get("a", stats(10)), info);
  });

  it("drops an entry when the file's size or timestamps change", () => {
    const cache = new ImageInfoCache();
    cache.set("a", stats(10), { format: "png" });
    assert.equal(cache.get("a", stats(11)), undefined);
    assert.equal(cache.size, 0);

    cache.set("b", stats(10, 1), { format: "png" });
    assert.equal(cache.get("b", stats(10, 2)), undefined);

    cache.set("c", stats(10, 1, 1), { format: "png" });
    assert.equal(cache.get("c", stats(10, 1, 2)), undefined);
  });

  it("returns undefined for unknown files", () => {
    assert.equal(new ImageInfoCache().get("a", stats(1)), undefined);
  });

  it("evicts the least recently used entry past the limit", () => {
    const cache = new ImageInfoCache(2);
    cache.set("a", stats(1), { name: "a" });
    cache.set("b", stats(1), { name: "b" });
    // Reading "a" makes "b" the least recently used.
    assert.deepEqual(cache.get("a", stats(1)), { name: "a" });
    cache.set("c", stats(1), { name: "c" });
    assert.equal(cache.size, 2);
    assert.equal(cache.get("b", stats(1)), undefined);
    assert.deepEqual(cache.get("a", stats(1)), { name: "a" });
    assert.deepEqual(cache.get("c", stats(1)), { name: "c" });
  });

  it("replaces an existing entry without growing", () => {
    const cache = new ImageInfoCache(2);
    cache.set("a", stats(1), { name: "old" });
    cache.set("a", stats(2), { name: "new" });
    assert.equal(cache.size, 1);
    assert.deepEqual(cache.get("a", stats(2)), { name: "new" });
  });

  it("forgets entries on delete and clear", () => {
    const cache = new ImageInfoCache();
    cache.set("a", stats(1), {});
    cache.set("b", stats(1), {});
    cache.delete("a");
    assert.equal(cache.get("a", stats(1)), undefined);
    cache.clear();
    assert.equal(cache.size, 0);
  });
});
