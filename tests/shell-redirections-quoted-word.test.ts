import { describe, expect, test } from "bun:test";
import { emergencyBrakeReason } from "../src/modules/analysis/brake/emergency-brake.ts";
import {
  type LexBudget,
  MAX_SUBSTITUTION_CHARS,
} from "../src/modules/analysis/shell/shell-lex-state.ts";
import { redirectionsIn } from "../src/modules/analysis/shell/shell-redirection-operators.ts";
import { normalizeShellRedirections } from "../src/modules/analysis/shell/shell-redirections.ts";
import { lexSegments } from "../src/modules/analysis/shell/shell-scanner.ts";
import type { ShellToken } from "../src/modules/analysis/shell/shell-token.ts";
import { commandSegments } from "../src/modules/analysis/walk/command-segments.ts";
import { defined, request } from "./helpers.ts";

/** The tokens of the first segment, its substitutions read as the shell does. */
function tokensOf(command: string): ShellToken[] {
  const budget: LexBudget = {
    tokensRemaining: Number.POSITIVE_INFINITY,
    substitutions: "lex",
    substitutionCharsRemaining: MAX_SUBSTITUTION_CHARS,
    quoting: "finder",
  };
  return defined(lexSegments(command, budget)[0]).tokens;
}

/** The operators of a command that is one word. */
function operatorsOf(word: string): { index: number; operator: string }[] {
  return redirectionsIn(defined(tokensOf(word)[0]));
}

/** `word word | operator:target operator:target`. */
function split(command: string): string {
  const { tokens, redirections } = normalizeShellRedirections(
    tokensOf(command),
  );
  const words = tokens.map((token) => token.value).join(" ");
  return `${words} | ${redirections.map((found) => `${found.operator}:${found.target}`).join(" ")}`;
}

const OPERATORS = [
  ">",
  "<",
  ">>",
  ">|",
  ">&",
  "&>",
  "&>>",
  "<<",
  "<<-",
  "<<<",
  "<&",
  "<>",
];

/** Words with a quoted or escaped last character, and their values. */
const WORDS: [string, string][] = [
  ['"x"', "x"],
  ["'x'", "x"],
  ["\\x", "x"],
  ["$'x'", "x"],
  ['$"x"', "x"],
  ['"a b"', "a b"],
  ['a"b"', "ab"],
  ['""', ""],
  ["a''", "a"],
  ['"$(x)"', "$(x)"],
  ["`x`", "`x`"],
];

const CASES = WORDS.flatMap(([word, value]) =>
  OPERATORS.map((operator) => [word, operator, value] as const),
);

describe("a redirection operator right after a quoted word", () => {
  test.each(CASES)("%s%s starts after the word", (word, operator, value) => {
    expect(operatorsOf(`${word}${operator}log`)).toEqual([
      { index: value.length, operator },
    ]);
  });

  test("an unquoted digit after a quote belongs to the word", () => {
    expect(operatorsOf('"a"2>&1')).toEqual([{ index: 2, operator: ">&" }]);
    expect(split('echo "a"2>&1')).toBe("echo a2 | >&:1");
  });

  test("a quoted operator is text", () => {
    expect(operatorsOf(`">"'>'\\>log`)).toEqual([]);
    expect(operatorsOf('">">>log')).toEqual([{ index: 1, operator: ">>" }]);
  });
});

describe("a redirection operator right after a quoted target", () => {
  test.each([
    ['>"x">y', "echo | >:x >:y"],
    [">'x'>>y", "echo | >:x >>:y"],
    [">\\x>y", "echo | >:x >:y"],
    [">$'x'>y", "echo | >:x >:y"],
    ['<"x">y', "echo | <:x >:y"],
    ['<"x"<<<y', "echo | <:x <<<:y"],
    ['>"xy">y', "echo | >:xy >:y"],
    ['>>"x">|y', "echo | >>:x >|:y"],
    ['2>"x">&1', "echo | 2>:x >&:1"],
  ])("%s keeps both redirections", (redirections, expected) => {
    expect(split(`echo ${redirections}`)).toBe(expected);
  });
});

describe("the words and redirections of a segment", () => {
  const visible = WORDS.filter(([, value]) => value !== "").flatMap(
    ([word, value]) =>
      OPERATORS.map((operator) => [word, operator, value] as const),
  );

  test.each(visible)("%s%s keeps the word whole", (word, operator, value) => {
    expect(split(`echo ${word}${operator}log`)).toBe(
      `echo ${value} | ${operator}:log`,
    );
  });

  test.each(OPERATORS.filter((operator) => !operator.startsWith("<<")))(
    "the segment's words are the same with a space before %s",
    (operator) => {
      for (const [word] of WORDS.slice(0, 7)) {
        const [glued] = commandSegments(`cat ${word}${operator}log`);
        const [spaced] = commandSegments(`cat ${word} ${operator}log`);
        expect(glued?.tokens).toEqual(defined(spaced).tokens);
      }
    },
  );
});

describe("the emergency brake reads a quoted word before an operator", () => {
  const brake = (command: string): string | undefined =>
    emergencyBrakeReason(request({ metadata: { command } }));
  const redirections = [
    ">log",
    "<in",
    ">>log",
    ">|log",
    ">&2",
    ">&log",
    "&>log",
    "&>>log",
    "<<<w",
    "<&3",
    "<>log",
    "<<E\nw\nE",
  ];

  test.each(redirections)(
    "the same with and without a space before %j",
    (to) => {
      for (const word of ['"/"', "'/'", "\\/", "$'/'", "/''", '"$(x)"', '"a"2'])
        expect([word, brake(`rm -rf ${word}${to}`)]).toEqual([
          word,
          brake(`rm -rf ${word} ${to}`),
        ]);
      expect(brake(`rm -rf "/"${to}`)).toBeString();
      expect(brake(`rm -rf "a"${to}`)).toBeUndefined();
    },
  );
});
