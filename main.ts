// First to pass: CSV column count.
//
// For every line of the input file, write how many CSV fields
// it holds under the brief's scanner, one decimal count per
// line, byte for byte:
//
//   - a double-quote toggles the in-quotes flag wherever it
//     stands, not only at the start of a field;
//   - except that a double-quote immediately followed by
//     another double-quote while inside quotes consumes both
//     as one literal quote and leaves the flag on;
//   - a comma while the flag is off ends a field, so the
//     count is one more than the outside-quote commas, and
//     an empty line has one field;
//   - a line ends at an LF and nowhere else, the flag resets
//     on every new line, and only U+002C and U+0022 mean
//     anything (no CR appears in any test).
//
// Method: one pass over the raw bytes. Comma, quote and LF
// are all ASCII, and no byte of a multi-byte UTF-8 sequence
// can equal an ASCII byte, so scanning bytes gives exactly
// the character scanner's answer on BOMs, NULs, emoji and
// every other script without decoding anything. Counts are
// written as decimal digits straight into a pre-sized output
// buffer, so the whole run is a single linear sweep with no
// per-line strings, no recursion and no regex - comfortably
// inside the tightest cap (3s) even on the 12 MB practice
// file, and far inside the 10-12s caps on the big ones.
//
// Input:  $MAKEFUN_INPUT_DIR/<id>.in   (fallback /input)
// Output: $MAKEFUN_OUTPUT_DIR/<id>.out (fallback /output)
// --selftest checks the corners and a reference scanner on
// generated cases without touching the grader's layout.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const COMMA = 44; // ,
const QUOTE = 34; // "
const LF = 10; // \n

export function solve(buf: Buffer): Buffer {
  if (buf.length === 0) return Buffer.alloc(0);

  // The answer file never exceeds 1 MiB under the brief's
  // bounds; start there and grow only if a stranger file
  // ever asks for more, so correctness never depends on it.
  let out = Buffer.alloc(1_048_576 + 16);
  let used = 0;
  const digits = new Uint8Array(12);

  const emit = (fields: number): void => {
    // Almost every count is one or two digits; write those
    // directly and keep the general path for the wide lines.
    if (used + 12 > out.length) {
      const bigger = Buffer.alloc(out.length * 2);
      out.copy(bigger);
      out = bigger;
    }
    if (fields < 10) {
      out[used++] = 48 + fields;
    } else if (fields < 100) {
      out[used++] = 48 + ((fields / 10) | 0);
      out[used++] = 48 + (fields % 10);
    } else {
      let n = fields;
      let k = 0;
      while (n > 0) {
        digits[k++] = 48 + (n % 10);
        n = (n / 10) | 0;
      }
      while (k > 0) out[used++] = digits[--k];
    }
    out[used++] = LF;
  };

  let fields = 1;
  let inQuotes = false;
  const end = buf.length;
  for (let i = 0; i < end; i++) {
    const byte = buf[i];
    if (byte === QUOTE) {
      if (inQuotes && i + 1 < end && buf[i + 1] === QUOTE) {
        i++; // doubled quote inside quotes: one literal quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (byte === COMMA) {
      if (!inQuotes) fields++;
    } else if (byte === LF) {
      emit(fields);
      fields = 1;
      inQuotes = false;
    }
  }
  // The brief ends every file with an LF, so this only fires
  // on a file that breaks its own promise; answer its last
  // partial line rather than dropping it.
  if (buf[end - 1] !== LF) emit(fields);

  return out.subarray(0, used);
}

// A slow, literal transcription of the brief's scanner over
// characters, kept only so --selftest can cross-check the
// byte sweep against an independent reading of the rules.
function reference(text: string): string {
  if (text.length === 0) return "";
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  const answers: string[] = [];
  for (const line of lines) {
    let fields = 1;
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') i++;
        else inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        fields++;
      }
    }
    answers.push(String(fields));
  }
  return answers.join("\n") + "\n";
}

function selftest(): number {
  const cases: Array<[string, string]> = [
    ["a,b,c\n", "3\n"],
    ['"x,y",2,"he said ""hi"""\n', "3\n"],
    ["\n", "1\n"],
    ['"a,b" ,c\n', "2\n"],
    [",,,\n", "4\n"],
    ["a,b,\n,a\n \n", "3\n2\n1\n"],
    ['say "hi, there", ok\n', "2\n"],
    ['"a""b,c",d\n"a"",b",c\n"a""",b\n', "2\n2\n2\n"],
    ['""\n"",""\n"""a,b""",c\n"",a\n""",a\n"""",a\n', "1\n2\n2\n2\n1\n2\n"],
    ['"\n"a,b\na,"b,c\na,b\n', "1\n1\n2\n2\n"],
    ['a,"b","c"\na,b"\na,b",c,d\n","\n",",\n","",\n', "3\n2\n2\n1\n2\n1\n"],
    ["'a,b'\n`a,b`\na;b;c\na\tb\n", "2\n2\n1\n1\n"],
    ["\n\n", "1\n1\n"],
    ["constructor\n__proto__\n", "1\n1\n"],
  ];
  for (const [input, expected] of cases) {
    const got = solve(Buffer.from(input, "utf8")).toString("utf8");
    if (got !== expected) {
      throw new Error(
        `case ${JSON.stringify(input)}: got ${JSON.stringify(got)}, ` +
          `want ${JSON.stringify(expected)}`,
      );
    }
    if (reference(input) !== expected) {
      throw new Error(`reference disagrees on ${JSON.stringify(input)}`);
    }
  }

  // Deterministic generated cross-check: lines built from the
  // only characters that matter plus decoys, compared against
  // the reference scanner, twice for byte-identical output.
  let seed = 0x2545f491;
  const next = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const alphabet = ['a', ",", '"', " ", "\\", "'", ";", "é", "😀", "\u0000"];
  const generated: string[] = [];
  for (let line = 0; line < 20000; line++) {
    const length = (next() * 40) | 0;
    let text = "";
    for (let i = 0; i < length; i++) {
      text += alphabet[(next() * alphabet.length) | 0];
    }
    generated.push(text);
  }
  // The wide corners the bounds allow: many fields, many
  // toggling quotes, one long quoted stretch of commas.
  generated.push("x,".repeat(69999) + "x");
  generated.push('a"'.repeat(69999));
  generated.push('"' + ",".repeat(20001) + '",z');
  generated.push('"'.repeat(69999));
  const whole = generated.join("\n") + "\n";
  const first = solve(Buffer.from(whole, "utf8"));
  const second = solve(Buffer.from(whole, "utf8"));
  if (!first.equals(second)) throw new Error("output not deterministic");
  if (first.toString("utf8") !== reference(whole)) {
    throw new Error("byte sweep disagrees with reference scanner");
  }

  console.log(
    `selftest ok: ${cases.length} fixed cases, ` +
      `${generated.length} generated lines cross-checked`,
  );
  return 0;
}

function main(argv: string[]): number {
  if (argv.includes("--selftest")) return selftest();
  const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const names = readdirSync(inputDir).filter((name) => name.endsWith(".in"));
  if (names.length !== 1) {
    throw new Error(`expected one .in file in ${inputDir}, found ${names.length}`);
  }
  const answer = solve(readFileSync(join(inputDir, names[0])));
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(outputDir, names[0].slice(0, -3) + ".out"), answer);
  return 0;
}

process.exit(main(process.argv.slice(2)));
