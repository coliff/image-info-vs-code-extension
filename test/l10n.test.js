"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { describe, it } = require("node:test");

const { language, localize } = require("../src/l10n");

const root = path.join(__dirname, "..");

function compareStrings(left, right) {
  return left.localeCompare(right, "en");
}

function placeholders(text) {
  return (text.match(/\{\d+\}/gu) ?? []).toSorted(compareStrings);
}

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

  for (const locale of ["de", "es", "fr", "it", "ja"]) {
    it(`keeps the placeholders of every ${locale} string`, () => {
      const bundle = readJson(`l10n/bundle.l10n.${locale}.json`);
      for (const [message, translated] of Object.entries(bundle)) {
        assert.deepEqual(placeholders(translated), placeholders(message));
      }
    });

    it(`translates every package.nls key into ${locale}`, () => {
      const english = Object.keys(readJson("package.nls.json")).toSorted(
        compareStrings,
      );
      const translated = Object.keys(
        readJson(`package.nls.${locale}.json`),
      ).toSorted(compareStrings);
      assert.deepEqual(translated, english);
    });

    it(`translates the same strings into ${locale} as Japanese`, () => {
      const japanese = Object.keys(
        readJson("l10n/bundle.l10n.ja.json"),
      ).toSorted(compareStrings);
      const translated = Object.keys(
        readJson(`l10n/bundle.l10n.${locale}.json`),
      ).toSorted(compareStrings);
      assert.deepEqual(translated, japanese);
    });
  }
});
