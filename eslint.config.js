"use strict";

const js = require("@eslint/js");
const prettier = require("eslint-config-prettier");
const globals = require("globals");

module.exports = [
  {
    ignores: ["**/*.vsix", ".vscode-test/**", "node_modules/**", "out/**"],
  },
  js.configs.all,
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
    },
  },
  prettier,
];
