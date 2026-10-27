"use strict";

const fs = require("fs");
const Module = require("module");

Module._extensions[".css"] = function loadCss(module, filename) {
  const css = fs.readFileSync(filename, "utf8");
  module._compile(`module.exports = ${JSON.stringify(css)};`, filename);
};
