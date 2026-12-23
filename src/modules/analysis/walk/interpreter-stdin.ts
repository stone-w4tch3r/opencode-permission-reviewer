// Whether a non-shell interpreter runs what its stdin carries: no script operand, or an explicit `-`.

import { shellBasename } from "../shell/shell-lexer.ts";
import type { ShellToken } from "../shell/shell-token.ts";
import {
  OPTIONS_WITH_VALUE,
  stopsBeforeTarget,
} from "./interpreter-options.ts";
import { INTERPRETER_SPECS } from "./interpreter-specs.ts";

/** Operands that mean stdin: `-`, and an empty one, which node, perl and ruby
 *  take as no script at all. */
const STDIN_OPERANDS = new Set(["-", ""]);

/**
 * Whether the interpreter that `words` start with takes its code from stdin:
 * an operand that means stdin says so, and so does the absence of any
 * operand, with options and the values of the options known to take one
 * skipped. The first other operand, or an option that supplies the code itself
 * (`-c`, `-e`, `-m`) or ends the search, means stdin is data. A first
 * non-option word counts as an operand, so an option whose grammar is not
 * known leaves stdin as data.
 */
export function interpreterReadsStdin(words: readonly ShellToken[]): boolean {
  const valueAt = (index: number): string => words[index]?.value ?? "";
  const name = shellBasename(valueAt(0));
  const spec = INTERPRETER_SPECS[name];
  const valued = (option: string): boolean =>
    OPTIONS_WITH_VALUE.has(option) || spec?.valueOptions?.has(option) === true;
  for (let index = 1; index < words.length; index += 1) {
    const word = valueAt(index);
    if (STDIN_OPERANDS.has(word)) return true;
    if (word === "--") return valueAt(index + 1) === "";
    if (!word.startsWith("-") || stopsBeforeTarget(word, name, spec))
      return false;
    if (valued(word)) index += 1;
  }
  return true;
}
