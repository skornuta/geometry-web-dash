// Account name rules (proxy/names.js).
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error plain JS module
import { flattenName, nameKey, nameProblem } from "../proxy/names.js";

test("ordinary names pass", () => {
  for (const n of ["Stas", "xX_Dasher_Xx", "Player123", "wave_god", "Classic", "Bassline", "Scunthorpe9", "Cassie", "grape_soda"]) {
    assert.equal(nameProblem(n), null, n);
  }
});

test("shape: 3-15 of letters, digits, underscore, with a letter", () => {
  for (const n of ["ab", "a".repeat(16), "has space", "emoji😀", "dot.name", "12345", "", null, 42]) {
    assert.notEqual(nameProblem(n), null, String(n));
  }
});

test("refused words are caught through case, look-alikes, separators and stretching", () => {
  const rot13 = (s: string) => s.replace(/[a-z]/g, (c) => String.fromCharCode((c.charCodeAt(0) - 97 + 13) % 26 + 97));
  const base = rot13("fuvg"); // a four-letter swear, kept out of the source in the clear
  const [a, b, c, d] = base;
  for (const n of [base, base.toUpperCase(), `${a}${b}1${d}`, `${a}_${b}_${c}_${d}`, `${a}${b}${c}${c}${c}${d}`, `xX${base}Xx`, `${base}99`]) {
    assert.equal(nameProblem(n), "That name is not allowed", n);
  }
});

test("reserved names are refused, and look-alike names share one key", () => {
  assert.equal(nameProblem("Admin"), "That name is reserved");
  assert.equal(nameProblem("R0bT0p"), "That name is reserved");
  assert.equal(nameKey("Dasher"), nameKey("d4sh3r"));
  assert.equal(nameKey("Dasher"), nameKey("D_a_s_h_e_r"));
  assert.equal(flattenName("Coool"), "col");
});
