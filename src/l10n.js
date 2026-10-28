"use strict";

// Outside the extension host (for example, in tests) there is no vscode
// Module, so strings fall back to English.
const vscode = loadVscode();

function loadVscode() {
  try {
    return require("vscode");
  } catch {
    return undefined;
  }
}

function localize(message, ...args) {
  if (vscode?.l10n) {
    return vscode.l10n.t(message, ...args);
  }
  return message.replaceAll(/\{(?<index>\d+)\}/gu, (match, index) =>
    index < args.length ? String(args[index]) : match,
  );
}

function language() {
  return vscode?.env?.language || "en";
}

module.exports = {
  language,
  localize,
};
