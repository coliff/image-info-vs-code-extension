"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { describe, it } = require("node:test");

const { language, localize } = require("../src/l10n");

const root = path.join(__dirname, "..");

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(root, name), "utf8"));
}

describe("l10n", () => {
  it("falls back to English outside VS Code", () => {
    assert.equal(language(), "en");
    assert.equal(localize("{0} bytes", "512"), "512 bytes");
    assert.equal(
      localize("{0} ({1} bytes)", "1 KB", "1,024"),
      "1 KB (1,024 bytes)",
    );
  });

  it("keeps the placeholders of every Japanese string", () => {
    const bundle = readJson("l10n/bundle.l10n.ja.json");
    for (const [message, translated] of Object.entries(bundle)) {
      const placeholders = (text) => (text.match(/\{\d+\}/gu) ?? []).sort();
      assert.deepEqual(placeholders(translated), placeholders(message));
    }
  });

  it("translates every package.nls key into Japanese", () => {
    const english = Object.keys(readJson("package.nls.json")).sort();
    const japanese = Object.keys(readJson("package.nls.ja.json")).sort();
    assert.deepEqual(japanese, english);
  });
});
