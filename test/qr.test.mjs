// The QR encoder inside the recap template (the instagram story fallback).
// It decodes each code with zbarimg when that tool is installed; otherwise it checks the structure only.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const tpl = fs.readFileSync(new URL("../src/page/template.html", import.meta.url), "utf8");
const a = tpl.indexOf("/* qr:start"), b = tpl.indexOf("/* qr:end */");
const qrMatrix = new Function(tpl.slice(a, b) + "; return qrMatrix;")();

function zbar() {
  for (const p of ["/opt/homebrew/bin/zbarimg", "/usr/local/bin/zbarimg", "/usr/bin/zbarimg"]) if (fs.existsSync(p)) return p;
  return null;
}

const INPUTS = [
  "https://devwrap.heedeo.com/u/ash",
  "https://devwrap.heedeo.com/u/abcdefghijklmnopqrstuvwx",
  "https://devwrap.heedeo.com",
  "x".repeat(120),
];

test("qr: the block is in the template, and the size fits the text", () => {
  assert.ok(a > 0 && b > a);
  assert.equal(qrMatrix("hi").length, 21, "version 1");
  assert.equal(qrMatrix("https://devwrap.heedeo.com/u/abcdefghijklmnopqrstuvwx").length, 33, "version 4");
  assert.equal(qrMatrix("x".repeat(400)), null, "too long for version 10");
});

test("qr: finder patterns and timing lines", () => {
  const M = qrMatrix(INPUTS[0]), n = M.length;
  for (const [x0, y0] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
    for (let i = 0; i < 7; i++) {
      assert.equal(M[y0][x0 + i], true);
      assert.equal(M[y0 + 6][x0 + i], true);
      assert.equal(M[y0 + i][x0], true);
    }
    assert.equal(M[y0 + 3][x0 + 3], true);
    assert.equal(M[y0 + 1][x0 + 1], false);
  }
  for (let i = 8; i < n - 8; i++) assert.equal(M[6][i], i % 2 === 0);
});

test("qr: zbarimg reads every code back", { skip: !zbar() && "zbarimg is not installed" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devwrap-qr-"));
  try {
    for (const t of INPUTS) {
      const M = qrMatrix(t), n = M.length, q = 4, s = 6, W = (n + 2 * q) * s;
      const px = Buffer.alloc(W * W, 255);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (M[y][x]) for (let i = 0; i < s; i++) px.fill(0, ((y + q) * s + i) * W + (x + q) * s, ((y + q) * s + i) * W + (x + q + 1) * s);
      const f = path.join(dir, "qr.pgm");
      fs.writeFileSync(f, Buffer.concat([Buffer.from(`P5 ${W} ${W} 255\n`), px]));
      assert.equal(execFileSync(zbar(), ["-q", "--raw", f], { encoding: "utf8" }).trim(), t);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
