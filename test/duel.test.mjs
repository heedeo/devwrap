// The duel (npx devwrap vs <handle>): row picking, copy, the card parser,
// the CLI's network calls against a local server, and ~/.devwrap/state.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadSrc } from "./helpers.mjs";

const D = await loadSrc("src/duel.ts");
const N = await loadSrc("src/net.ts");
const S = await loadSrc("src/state.ts");

const side = (o = {}) => ({ activeDays: 100, activeWeeks: 30, longestStreak: 10, agentsUsed: 2, longestSession: 120, tokenBand: 2, ...o });

test("pickRows: five rows, token band last, each side wins one when the data allows", () => {
  // You lead on the first five rows; they lead only on tokens. The token row comes in.
  const rows = D.pickRows(side({ activeDays: 200, activeWeeks: 40, longestStreak: 20, agentsUsed: 3, longestSession: 300, tokenBand: 1 }), side());
  assert.equal(rows.length, 5);
  assert.ok(rows.some((r) => r.win === "you") && rows.some((r) => r.win === "them"));
  assert.ok(rows.some((r) => r.id === "tokenBand"), "the token band row gives them their win");
  assert.equal(rows[0].id, "activeDays", "priority order kept");

  // Mixed results already: the top five, no token row.
  const mixed = D.pickRows(side({ activeDays: 200 }), side({ longestStreak: 30 }));
  assert.deepEqual(mixed.map((r) => r.id), ["activeDays", "longestStreak", "activeWeeks", "agentsUsed", "longestSession"]);
});

test("pickRows: when the data cannot give both sides a row, the top five show as they are", () => {
  const rows = D.pickRows(side({ activeDays: 300, activeWeeks: 50, longestStreak: 40, agentsUsed: 5, longestSession: 600, tokenBand: 4 }), side());
  assert.equal(rows.length, 5);
  assert.ok(rows.every((r) => r.win === "you"));
  assert.ok(!rows.some((r) => r.id === "tokenBand"));
});

test("pickRows: unknown values (an older card) are skipped", () => {
  const rows = D.pickRows(side(), side({ activeWeeks: null, longestSession: null, tokenBand: null }));
  assert.deepEqual(rows.map((r) => r.id), ["activeDays", "longestStreak", "agentsUsed"]);
});

test("makeDuel: kind copy for a win, a loss and a tie; tokens only as a band", () => {
  const win = D.makeDuel("ash", side({ activeDays: 200, longestStreak: 30 }), side({ agentsUsed: 4 }));
  assert.equal(win.result, "you");
  assert.equal(win.line, "you take this round. @ash gets a rematch next month.");
  const loss = D.makeDuel("ash", side({ agentsUsed: 4 }), side({ activeDays: 200, longestStreak: 30 }));
  assert.equal(loss.result, "them");
  assert.equal(loss.line, "@ash takes this round. rematch next month.");
  assert.ok(loss.you >= 1, "the loser still wins a row");
  const tie = D.makeDuel("ash", side(), side());
  assert.equal(tie.result, "tie");
  assert.equal(tie.line, "dead even. rematch next month.");
  const tok = D.makeDuel("ash", side({ activeDays: 200, activeWeeks: 40, longestStreak: 20, agentsUsed: 3, longestSession: 300, tokenBand: 0 }), side({ tokenBand: 3 }));
  const t = tok.rows.find((r) => r.id === "tokenBand");
  assert.deepEqual([t.you, t.them], ["under 1M", "100M+"]);
  assert.equal(D.minutesLabel(412), "6 h 52 min");
});

test("localSide: from the per-day counts", () => {
  const s = D.localSide(2026, [{ a: "claude", d: [[0, 1, 5, 2_000_000, 30], [1, 1, 5, 0, 30]] }, { a: "codex", d: [[9, 1, 1, 0, 2]] }], 95);
  assert.deepEqual(s, { activeDays: 3, activeWeeks: 2, longestStreak: 2, agentsUsed: 2, longestSession: 95, tokenBand: 1 });
});

test("parseDuelCard: refuses anything unexpected", () => {
  const ok = { v: 1, handle: "ash", year: 2026, activeDays: 9, activeWeeks: 3, longestStreak: 4, agentsUsed: 2, longestSession: 60, tokenBand: 2, selfReported: true };
  assert.deepEqual(D.parseDuelCard(ok, "ash"), ok);
  assert.equal(D.parseDuelCard({ ...ok, handle: "bo" }, "ash"), null, "another handle");
  assert.equal(D.parseDuelCard({ ...ok, activeDays: 999 }, "ash"), null);
  assert.equal(D.parseDuelCard({ ...ok, activeDays: "9" }, "ash"), null);
  assert.equal(D.parseDuelCard(null, "ash"), null);
  assert.equal(D.parseDuelCard({ ...ok, tokenBand: 9 }, "ash").tokenBand, null, "a bad optional value is dropped");
});

test("cleanHandle and apiOrigin", () => {
  assert.equal(N.cleanHandle("@Ash_1"), "ash_1", "an old handle still works");
  assert.equal(N.cleanHandle("a"), "a", "a one-letter github username");
  assert.equal(N.cleanHandle("@Octo-Cat"), "octo-cat");
  assert.equal(N.cleanHandle("-"), null);
  assert.equal(N.cleanHandle("a".repeat(40)), null);
  assert.equal(N.cleanHandle("ash smith"), null);
  assert.equal(N.apiOrigin({}), "https://devwrap.heedeo.com");
  assert.equal(N.apiOrigin({ DEVWRAP_API: "http://localhost:8799/" }), "http://localhost:8799");
  assert.equal(N.apiOrigin({ DEVWRAP_API: "https://evil.example" }), "https://devwrap.heedeo.com", "only a local worker may override");
});

/** A local stand-in for the site API. */
async function server(handler) {
  const s = http.createServer(handler);
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return { origin: `http://127.0.0.1:${s.address().port}`, close: () => new Promise((r) => s.close(r)) };
}

test("fetchDuelCard: a card, a 404, bad json and a timeout all resolve", async () => {
  const card = { v: 1, handle: "ash", year: 2026, activeDays: 9, activeWeeks: 3, longestStreak: 4, agentsUsed: 2, longestSession: 60, tokenBand: 2, selfReported: true };
  const srv = await server((req, res) => {
    if (req.url === "/api/vs/ash") return res.end(JSON.stringify(card));
    if (req.url === "/api/vs/bad") return res.end("not json");
    if (req.url === "/api/vs/slow") return; // never answers
    res.statusCode = 404;
    res.end("{}");
  });
  try {
    assert.deepEqual(await N.fetchDuelCard("ash", srv.origin), card);
    assert.equal(await N.fetchDuelCard("nobody", srv.origin), null);
    assert.equal(await N.fetchDuelCard("bad", srv.origin), null);
    const t0 = Date.now();
    assert.equal(await N.fetchDuelCard("slow", srv.origin), null);
    assert.ok(Date.now() - t0 < 4500, "3 second timeout");
  } finally {
    await srv.close();
  }
});

test("publishCard: the challenge is answered once, the ref and token are sent", async () => {
  const seen = [];
  const srv = await server((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      const j = JSON.parse(b);
      seen.push(j);
      if (j.handle === "taken") { res.statusCode = 409; return res.end(JSON.stringify({ error: "taken", message: "that handle is taken. pick another." })); }
      if (!j.challenge && !j.deleteToken) { res.statusCode = 202; return res.end(JSON.stringify({ error: "challenge", challenge: "c.1" })); }
      res.end(JSON.stringify({ url: "https://devwrap.heedeo.com/u/" + j.handle, handle: j.handle, deleteToken: "tok_0123456789abcdef" }));
    });
  });
  try {
    const payload = { v: 2 };
    const r = await N.publishCard({ payload, handle: "ash", ref: "bo" }, srv.origin, async () => {});
    assert.deepEqual(r, { ok: true, url: "https://devwrap.heedeo.com/u/ash", handle: "ash", token: "tok_0123456789abcdef" });
    assert.equal(seen.length, 2);
    assert.equal(seen[1].challenge, "c.1");
    assert.equal(seen[1].ref, "bo");
    const again = await N.publishCard({ payload, handle: "ash", token: "tok_0123456789abcdef", ref: "ash" }, srv.origin, async () => {});
    assert.equal(again.ok, true);
    assert.equal(seen[2].deleteToken, "tok_0123456789abcdef");
    assert.equal(seen[2].ref, undefined, "no self ref");
    // A republish sends x: null. The key must be absent, so the server keeps the stored x.
    await N.publishCard({ payload, handle: "ash", token: "tok_0123456789abcdef", x: null }, srv.origin, async () => {});
    assert.equal("x" in seen[3], false, "no x key on a republish");
    await N.publishCard({ payload, handle: "ash", token: "tok_0123456789abcdef", x: "ash_x" }, srv.origin, async () => {});
    assert.equal(seen[4].x, "ash_x");
    const taken = await N.publishCard({ payload, handle: "taken" }, srv.origin, async () => {});
    assert.deepEqual(taken, { ok: false, error: "taken", message: "that handle is taken. pick another." });
    const down = await N.publishCard({ payload, handle: "ash" }, "http://127.0.0.1:9", async () => {});
    assert.equal(down.error, "network");
  } finally {
    await srv.close();
  }
});

test("fetchSince: sends the token, returns the count or null", async () => {
  let auth = "";
  const srv = await server((req, res) => {
    auth = req.headers.authorization;
    if (!req.url.startsWith("/api/since/ash?t=")) { res.statusCode = 404; return res.end("{}"); }
    res.end(JSON.stringify({ handle: "ash", since: 5, dueled: 2 }));
  });
  try {
    assert.equal(await N.fetchSince("ash", "tok_0123456789abcdef", 5, srv.origin), 2);
    assert.equal(auth, "Bearer tok_0123456789abcdef");
    assert.equal(await N.fetchSince("bo", "tok_0123456789abcdef", 5, srv.origin), null);
  } finally {
    await srv.close();
  }
});

test("state: owner-only file, bad files ignored, the come-back line", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "devwrap-state-"));
  try {
    assert.equal(S.readState(home), null);
    assert.equal(S.writeState({ v: 1, handle: "ash", token: "tok_0123456789abcdef", seenAt: 7 }, home), true);
    assert.deepEqual(S.readState(home), { v: 1, handle: "ash", token: "tok_0123456789abcdef", seenAt: 7 });
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(S.statePath(home)).mode & 0o777, 0o600);
      assert.equal(fs.statSync(path.dirname(S.statePath(home))).mode & 0o777, 0o700);
    }
    fs.writeFileSync(S.statePath(home), JSON.stringify({ v: 1, handle: "BAD HANDLE", token: "x" }));
    assert.equal(S.readState(home), null);
    fs.writeFileSync(S.statePath(home), "{not json");
    assert.equal(S.readState(home), null);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
  assert.equal(S.comeBackLine(null), null);
  assert.equal(S.comeBackLine(0), null);
  assert.equal(S.comeBackLine(1), "1 person dueled you since last time.");
  assert.equal(S.comeBackLine(2), "2 people dueled you since last time.");
});
