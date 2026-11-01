"use strict";

const fs = require("node:fs");
const Module = require("node:module");

Module._extensions[".css"] = function loadCss(module, filename) {
  const css = fs.readFileSync(filename, "utf8");
  module._compile(`module.exports = ${JSON.stringify(css)};`, filename);
};
