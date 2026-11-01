"use strict";

const js = require("@eslint/js");
const prettier = require("eslint-config-prettier");
const nodePlugin = require("eslint-plugin-n");
const regexp = require("eslint-plugin-regexp");
const unicorn = require("eslint-plugin-unicorn").default;
const globals = require("globals");

module.exports = [
  {
    ignores: ["**/*.vsix", ".vscode-test/**", "node_modules/**", "out/**"],
  },
  js.configs.all,
  nodePlugin.configs["flat/recommended-script"],
  regexp.configs["flat/recommended"],
  unicorn.configs.recommended,
  {
    files: ["**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      globals: globals.node,
      sourceType: "commonjs",
    },
    rules: {
      // Image parsers use bitwise math, magic numbers, continue, and long functions.
      complexity: "off",
      "func-style": "off",
      "id-length": [
        "error",
        {
          exceptions: ["x", "y"],
        },
      ],
      "max-classes-per-file": "off",
      "max-lines": "off",
      "max-lines-per-function": "off",
      "max-params": "off",
      "max-statements": "off",
      // The vscode module is provided by the extension host at runtime.
      "n/no-missing-require": [
        "error",
        {
          allowModules: ["vscode"],
        },
      ],
      "no-bitwise": "off",
      "no-continue": "off",
      "no-magic-numbers": "off",
      "no-ternary": "off",
      "no-undefined": "off",
      "no-underscore-dangle": [
        "error",
        {
          allow: ["_compile", "_extensions"],
        },
      ],
      "no-unused-vars": [
        "error",
        {
          args: "after-used",
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
      "no-use-before-define": [
        "error",
        {
          classes: false,
          functions: false,
          variables: true,
        },
      ],
      "no-void": "off",
      "one-var": "off",
      "prefer-destructuring": [
        "error",
        {
          array: false,
          object: true,
        },
      ],
      "sort-keys": "off",
      // Unicorn rules that clash with this codebase's conventions:
      // - camelCase file names and VS Code setting names are kept as-is.
      // - byte offsets and magic numbers mirror their format specs.
      // - null is the deliberate "no value" sentinel in the parsers.
      // - the extension is bundled as CommonJS.
      // - no-useless-undefined conflicts with core consistent-return.
      "unicorn/consistent-boolean-name": "off",
      "unicorn/filename-case": "off",
      "unicorn/max-nested-calls": "off",
      "unicorn/name-replacements": "off",
      "unicorn/no-computed-property-existence-check": "off",
      "unicorn/no-null": "off",
      "unicorn/no-unnecessary-parameters": "off",
      "unicorn/no-useless-recursion": "off",
      "unicorn/no-useless-undefined": "off",
      "unicorn/numeric-separators-style": "off",
      "unicorn/prefer-early-return": "off",
      "unicorn/prefer-module": "off",
      "unicorn/prefer-simple-condition-first": "off",
      "unicorn/prefer-ternary": "off",
    },
  },
  {
    files: ["**/*.mjs"],
    languageOptions: {
      sourceType: "module",
    },
    rules: {
      // Stylelint disables rules with null.
      "unicorn/no-null": "off",
    },
  },
  prettier,
];
