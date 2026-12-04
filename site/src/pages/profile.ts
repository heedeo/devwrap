// /u/:handle: the archetype trading card, plus the score breakdown.
import { artSvg } from "../art";
import { AGENT_NAMES, cardStats, verdictOf } from "../card";
import type { CrewRow, Entry, Rank } from "../db";
import { appealUrl, boardNote } from "../integrity";
import { profileSentence } from "../agent";
import { archetypeInfo, hubForAgent } from "../hubs";
import { MIN_CARDS, median, modelGroups, modelSlug, type Snapshot } from "../snapshot";
import { MARK, ORIGIN, SITE, esc, fmt, page } from "../html";
import { publishedStats } from "../published";
import { storyHead, storyHtml } from "./story";

const CSS = `
.pf{display:grid;grid-template-columns:460px 1fr;gap:56px;margin-top:48px;align-items:start}
.card{background:var(--paper);border:1px solid #dfe1f0;display:flex;flex-direction:column}
.card .art{position:relative;aspect-ratio:4/3}
.card .pic{position:absolute;left:50%;top:54%;transform:translate(-50%,-50%);width:78%}
.card .pic svg{display:block;width:100%;height:auto}
.card .tag{position:absolute;left:22px;top:20px;display:flex;align-items:center;gap:8px;font-size:15px;font-weight:500;z-index:1}
.card .tag .mk{height:15px;color:#fff}
.card .tag b{font-weight:500;letter-spacing:-.045em;font-size:16px}
.card .tag span{opacity:.75}
.fb{position:relative;padding:24px 26px 20px}
.fb .k{font-size:14px}
.fb .name{font-size:44px;font-weight:650;letter-spacing:-.045em;line-height:.98;margin-top:6px;padding-right:100px}
.fb .ship{font-size:16px;margin-top:10px;color:#2a2d44;padding-right:100px}
.stamp{position:absolute;right:20px;top:-46px;width:104px;height:104px;border-radius:50%;border:3px double var(--accent);color:var(--accent);background:var(--paper);
  display:grid;place-items:center;text-align:center;transform:rotate(-12deg)}
.stamp b{display:block;font-size:var(--fs,22px);font-weight:700;letter-spacing:-.03em;line-height:1}
.stamp small{display:block;font-size:9.5px;font-weight:550;margin-top:3px}
.strip{display:flex;align-items:center;justify-content:space-between;gap:16px;background:var(--blue);color:#fff;padding:12px 16px;margin-top:18px}
.strip .px{font-size:58px;line-height:.86}
.strip .px small{font-family:"Geist",sans-serif;font-size:16px;font-weight:600;opacity:.75;margin-left:3px;letter-spacing:-.02em}
.strip .tl{text-align:right}
.strip .tl b{display:block;font-size:24px;font-weight:650;letter-spacing:-.03em;line-height:1.05}
.strip .tl span{font-size:13px;opacity:.8}
.cells{display:grid;grid-template-columns:repeat(3,1fr);border-left:1px solid #dfe1f0}
.cells > div{border-right:1px solid #dfe1f0;border-bottom:1px solid #dfe1f0;padding:12px 14px 14px;min-width:0}
.cells .px{font-size:30px;line-height:1;white-space:nowrap}
.cells .sm{font-size:13px;color:var(--mute);margin-top:4px}
.ff{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:16px;font-size:13px;font-weight:550;color:var(--mute)}
.ff .fm{display:flex;align-items:center;gap:7px;color:var(--ink)}
.ff .fm .mk{height:13px;color:var(--blue)}
.ff .fm b{font-weight:500;letter-spacing:-.045em;font-size:15px}
.ff > span:last-child{white-space:nowrap}
.ff > span:last-child b{color:var(--ink);font-weight:620}

.side .k{font-size:15px}
.side .h2{margin-top:8px}
.side .rank{margin-top:10px;font-size:17px;color:#2a2d44}
.side .sum{margin-top:12px;font-size:17px;line-height:1.45;color:#2a2d44;max-width:560px}
.parts{margin-top:28px;border-top:1px solid var(--line)}
.parts > div{padding:12px 0;border-bottom:1px solid var(--line)}
.parts .row{display:flex;justify-content:space-between;font-size:15px;font-weight:560}
.parts .row span:last-child{font-variant-numeric:tabular-nums;color:var(--mute);font-weight:500}
.bar{height:6px;background:var(--soft);margin-top:8px}
.bar i{display:block;height:100%;background:var(--blue)}
.facts{margin-top:28px;display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--line);border-left:1px solid var(--line)}
.facts > div{border-right:1px solid var(--line);border-bottom:1px solid var(--line);padding:14px 16px;background:var(--paper)}
.facts .px{font-size:28px;line-height:1}
.facts .sm{font-size:13px;color:var(--mute);margin-top:4px}
.side .acts{display:flex;gap:10px;flex-wrap:wrap;margin-top:28px}
.sub{font-size:15px;font-weight:600;letter-spacing:-.01em;margin-top:28px}
.cmp{list-style:none;margin-top:10px;border-top:1px solid var(--line)}
.cmp li{display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-bottom:1px solid var(--line);font-size:15px}
.cmp li span:last-child{color:var(--mute);text-align:right}
.cmp b{color:var(--ink);font-weight:620}
.note{font-size:13px;color:var(--mute);margin-top:8px}
.xp{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.xp a{border:1px solid #c9cad6;background:var(--paper);padding:7px 12px;font-size:14px;font-weight:540;text-decoration:none}
.xp a:hover{border-color:var(--ink)}
.shot{margin-top:28px}
.shot img{display:block;width:100%;height:auto;border:1px solid var(--line)}
.shot figcaption{font-size:13px;color:var(--mute);margin-top:8px}
.make{margin-top:28px;border:1px solid var(--line);background:var(--paper);padding:18px 20px;font-size:15px}
.make b{font-weight:620}
@media (max-width:960px){
  .pf{grid-template-columns:minmax(0,1fr);gap:36px;margin-top:20px}
  .card{max-width:460px;width:100%;margin:0 auto}
  .fb{padding:20px 18px 16px}
  .fb .name{font-size:36px;padding-right:84px}
  .fb .ship{padding-right:84px}
  .stamp{width:88px;height:88px;top:-40px;right:14px}
  .strip .px{font-size:48px}
  .cells .px{font-size:24px}
  .ff{flex-direction:column;align-items:flex-start;gap:6px}
}
`;

/** "compare with the board" rows. Only with enough cards for a median to mean something. */
function compareRows(p: Entry["payload"], snap: Snapshot | undefined): { rows: { label: string; value: string; median: string; rel: string }[]; cards: number } | null {
  if (!snap || snap.year !== p.year || snap.cards.length < MIN_CARDS) return null;
  const rows: [string, number, number | null, string][] = [
    ["prompts", p.totals.prompts, median(snap.cards.map((c) => c.prompts)), ""],
    ["hours with agents", p.totals.hours, median(snap.cards.map((c) => c.hours)), ""],
    ["longest streak", p.streak?.days ?? 0, median(snap.cards.map((c) => c.streak)), " days"],
    ["score", p.score.total, median(snap.cards.map((c) => c.score)), ""],
  ];
  const out = rows
    .filter(([, , m]) => m != null && m > 0)
    .map(([l, v, m, u]) => {
      const x = v / (m as number);
      const rel = x >= 1.5 ? `${x.toFixed(1)}x the median` : x <= 0.67 ? "below the median" : "near the median";
      return { label: l, value: fmt(v) + u, median: fmt(m as number) + u, rel };
    });
  return out.length ? { rows: out, cards: snap.cards.length } : null;
}

function compare(p: Entry["payload"], snap: Snapshot | undefined): string {
  const c = compareRows(p, snap);
  if (!c) return "";
  const lines = c.rows.map((r) => `<li><span>${esc(r.label)}</span><span><b>${r.value}</b> vs ${r.median} · ${r.rel}</span></li>`);
  return `<h2 class="sub">compared with the ${p.year} board</h2><ul class="cmp">${lines.join("")}</ul><p class="note">board medians from ${fmt(c.cards)} published cards.</p>`;
}

/** Links to the archetype, agent and model hubs this card belongs to. */
function exploreLinks(p: Entry["payload"], snap: Snapshot | undefined): { href: string; label: string }[] {
  const links: { href: string; label: string }[] = [];
  const arch = archetypeInfo(p.archetype.id);
  if (arch) links.push({ href: `/archetypes/${arch.id}`, label: arch.name.toLowerCase() });
  const seen = new Set<string>();
  for (const a of p.agents) {
    const h = a.prompts > 0 ? hubForAgent(a.id) : null;
    if (h && !seen.has(h.slug)) {
      seen.add(h.slug);
      links.push({ href: `/${h.slug}`, label: `${h.name} wrapped` });
    }
  }
  const groups = snap ? modelGroups(snap) : [];
  for (const m of p.topModels) {
    const g = groups.find((x) => x.slug === modelSlug(m));
    if (g) links.push({ href: `/models/${g.slug}`, label: `${g.name} users` });
  }
  return links;
}

function explore(p: Entry["payload"], snap: Snapshot | undefined): string {
  const links = exploreLinks(p, snap).map((l) => `<a href="${esc(l.href)}">${esc(l.label)}</a>`);
  return links.length ? `<h2 class="sub">explore</h2><div class="xp">${links.join("")}</div>` : "";
}

/** JSON-LD for a profile: a ProfilePage about one person. */
function profileLd(e: Entry): unknown {
  const p = e.payload;
  const url = `${ORIGIN}/u/${encodeURIComponent(e.handle)}`;
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url,
    name: `${e.handle}'s devwrap ${p.year}`,
    dateModified: new Date(e.updated_at).toISOString(),
    mainEntity: {
      "@type": "Person",
      name: e.handle,
      identifier: e.handle,
      url,
      description: profileSentence(e.handle, p),
      image: `${ORIGIN}/og/${encodeURIComponent(e.handle)}.png`,
    },
    isPartOf: { "@type": "WebSite", name: "devwrap", url: ORIGIN + "/" },
  };
}

/** The board line: a rank band for a clean card, else why it is not on the board. Every card is self-reported. */
export function rankLine(e: Entry, r: Rank): string {
  const p = e.payload;
  if (p.demo) return "demo card. it stays off the board.";
  let s: string;
  if (r.state === "clean")
    s = /^top/.test(r.label)
      ? `${esc(r.label)} on the ${p.year} board, out of ${fmt(r.of)} ranked cards.`
      : `rank ${esc(r.label)} of ${fmt(r.of)} on the ${p.year} board.`;
  else s = esc(boardNote(r.state));
  if (r.state === "suspect") s += ` think this is wrong? <a href="${esc(appealUrl(e.handle))}" target="_blank" rel="noopener">appeal</a>.`;
  return `${s} <span class="srt">self-reported</span>`;
}

/** "recruited N" and the weekly crew board, when there is something to show. */
export function socialHtml(o: { e: Entry; recruits?: number; crew?: CrewRow[] }, cls: { h2: string; note: string; list: string }): string {
  const out: string[] = [];
  if (o.recruits) out.push(`<p class="${cls.note}" style="font-size:15px;color:inherit">recruited <b>${fmt(o.recruits)}</b>. each one published a clean card after a duel or an invite.</p>`);
  if (o.crew && o.crew.length > 1)
    out.push(
      `<h2 class="${cls.h2}" style="margin-top:28px">crew this week</h2><ul class="${cls.list}">${o.crew
        .map((c, i) => `<li><span>${i + 1}. <a href="/u/${esc(c.handle)}">${esc(c.handle)}</a>${c.me ? " (this card)" : ""}</span><span><b>${fmt(c.week_days)}</b> ${c.week_days === 1 ? "day" : "days"} this week</span></li>`)
        .join("")}</ul><p class="${cls.note}">everyone ${esc(o.e.handle)} dueled, both ways. resets monday 00:00 utc. self-reported.</p>`,
    );
  return out.join("\n");
}

const SRT_CSS = `.srt{display:inline-block;border:1px solid #c9cad6;padding:0 7px;font-size:12px;font-weight:540;color:#585c76;margin-left:4px;vertical-align:1px;white-space:nowrap}`;

/** The name line: the handle as typed, its GitHub profile for new cards, and the x handle. */
function whoLine(e: Entry): string {
  const name = esc(e.display || e.handle);
  const gh = e.github ? ` · <a href="https://github.com/${esc(e.handle)}" rel="noopener">github.com/${name}</a>` : "";
  const x = e.x_handle ? ` · <a href="https://x.com/${esc(e.x_handle)}" rel="noopener">@${esc(e.x_handle)}</a>` : "";
  return name + gh + x;
}

export function profilePage(o: { e: Entry; rank: Rank; nonce: string; snap?: Snapshot; recruits?: number; crew?: CrewRow[] }): string {
  const { e } = o;
  const p = e.payload;
  const handle = esc(e.handle);
  const name = esc(e.display || e.handle);
  const stats = cardStats(p);
  const v = verdictOf(p.bot.score);
  const url = `${ORIGIN}/u/${encodeURIComponent(e.handle)}`;
  const xText = `my ${p.year} devwrap score is ${p.score.total}. ${p.score.tier}, ${p.archetype.name.toLowerCase()}. what's yours? npx devwrap`;
  const xHref = `https://x.com/intent/post?text=${encodeURIComponent(xText)}&url=${encodeURIComponent(url)}`;

  const card = `<article class="card" aria-label="${name}'s devwrap card">
  <div class="art blue"><div class="tag">${MARK}<b>heedeo</b><span>· wrapped ${p.year}</span></div><div class="pic">${artSvg(p.archetype.id)}</div></div>
  <div class="fb">
    <div class="stamp" style="--fs:${v === "challenge" ? "15px" : "22px"}" aria-label="heedeo verdict ${v}"><div><b>${v}</b><small>heedeo verdict</small></div></div>
    <div class="k">${name}'s ${p.year} archetype</div>
    <div class="name">${esc(p.archetype.name)}</div>
    <div class="ship">shipped as ${esc(p.shipped.title)}.</div>
    <div class="strip"><span class="px">${p.score.total}<small>/100</small></span><div class="tl"><b>${esc(p.score.tier)}</b><span>devwrap score</span></div></div>
    <div class="cells">${stats.map(([n, l]) => `<div><div class="px">${esc(n)}</div><div class="sm">${esc(l)}</div></div>`).join("")}</div>
    <div class="ff"><span class="fm">${MARK}<b>heedeo</b></span><span><b>npx devwrap</b> · ${SITE}</span></div>
  </div>
</article>`;

  const parts = p.score.parts
    .map(
      (q) => `<div><div class="row"><span>${esc(q.id)}</span><span>${q.points} / ${q.max}</span></div><div class="bar"><i style="width:${Math.round((q.points / q.max) * 100)}%"></i></div></div>`,
    )
    .join("");
  const facts: [string, string][] = [
    [fmt(p.totals.prompts), "prompts"],
    ...(p.totals.costUSD > 0 ? ([["$" + fmt(p.totals.costUSD), "credits burnt, full api price"]] as [string, string][]) : []),
    [fmt(p.totals.hours), "hours with agents"],
    [fmt(p.totals.activeDays), "active days"],
    [p.streak ? fmt(p.streak.days) : "0", "day streak"],
    [fmt(p.rage.count), "rage prompts"],
    [String(p.bot.score), "bot score, " + p.bot.band],
  ];
  if (p.git) facts.push([fmt(p.git.commits), "commits"]);
  if (p.split) facts.push([p.split.agentPct + "%", "lines by agents"]);
  const agents = p.agents.map((a) => AGENT_NAMES[a.id] ?? a.id).join(", ");

  const body = `<main class="wrap pf">
${card}
<section class="side">
  <div class="k">${whoLine(e)}</div>
  <h1 class="h2">${name}'s ${p.year}: ${p.score.total} points, ${esc(p.score.tier)}.</h1>
  <p class="sum">${esc(profileSentence(e.display || e.handle, p))}</p>
  <p class="rank">${rankLine(e, o.rank)}</p>
  <div class="parts">${parts}</div>
  <div class="facts">${facts.map(([n, l]) => `<div><div class="px">${esc(n)}</div><div class="sm">${esc(l)}</div></div>`).join("")}</div>
  ${agents ? `<p class="rank" style="font-size:15px;margin-top:18px">with ${esc(agents)}${p.topModels.length ? `. top models: ${esc(p.topModels.join(", "))}` : ""}.</p>` : ""}
  ${compare(p, o.snap)}
  ${socialHtml(o, { h2: "sub", note: "note", list: "cmp" })}
  ${explore(p, o.snap)}
  <div class="acts"><a class="btn solid" href="${esc(xHref)}" target="_blank" rel="noopener">post on x</a><a class="btn" href="/u/${handle}/vs">duel ${name}</a></div>
  <div class="make">make yours: <b>npx devwrap</b>. it runs on your machine. 0 bytes sent unless you publish or duel.</div>
  <figure class="shot"><img src="/og/${encodeURIComponent(e.handle)}.png?v=${e.updated_at.toString(36)}" width="1200" height="630" loading="lazy" decoding="async" alt="${handle}'s devwrap ${p.year} card: ${esc(p.archetype.name.toLowerCase())}, score ${p.score.total}, ${esc(p.score.tier)}"><figcaption>the share card. <a href="/og/${encodeURIComponent(e.handle)}.png" download="${handle}-devwrap-${p.year}.png">download it</a>.</figcaption></figure>
</section>
</main>`;

  return page(
    {
      title: `${e.handle}'s devwrap ${p.year}: ${p.archetype.name.toLowerCase()}, score ${p.score.total}`,
      description: `${profileSentence(e.handle, p)} what's yours? npx devwrap`,
      path: `/u/${encodeURIComponent(e.handle)}`,
      image: `${ORIGIN}/og/${encodeURIComponent(e.handle)}.png?v=${e.updated_at.toString(36)}`,
      imageAlt: `${e.handle}'s devwrap ${p.year} card: ${p.archetype.name}, score ${p.score.total}`,
      noindex: p.demo,
      md: true,
      ld: [profileLd(e)],
    },
    body,
    { css: CSS + SRT_CSS, nonce: o.nonce },
  );
}

export function notFoundPage(nonce: string, what = "no card here."): string {
  return page(
    { title: "not found · devwrap", description: "this page does not exist.", path: "/404", noindex: true },
    `<main class="wrap" style="padding-top:96px"><div class="k">404</div><h1 class="h1" style="margin-top:10px">${esc(what)}</h1><p class="lede" style="margin-top:16px">make your own card: run <b>npx devwrap</b>.</p><p style="margin-top:28px"><a class="btn" href="/">back to the leaderboard</a></p></main>`,
    { nonce },
  );
}

// ---------- /u/:handle as a story ----------
// The published story plays the full CLI template in published mode. The
// profile text, the JSON-LD and the hub links sit below the frame, so search
// engines and people who scroll get the same facts as the old profile page.
// Class names start with dwp- so they never meet the template's own classes.

const STORY_CSS = `
html,body{height:auto}
body{min-height:100%;overflow-x:hidden;overflow-y:auto;justify-content:flex-start}
#stage{flex:none;margin-top:2vh}
.dwp-more{display:none}
@media (max-width:640px) and (min-aspect-ratio:9/22) and (max-aspect-ratio:3/4){
  #stage{margin-top:0;height:calc(100vh - var(--dwn) - 48px);height:calc(100dvh - var(--dwn) - 48px)}
  .dwp-more{display:flex}
}
.dwp-more{align-self:stretch;height:48px;align-items:center;justify-content:center;gap:8px;font:560 14px/1 "Geist",system-ui,sans-serif;color:#15172b;text-decoration:none;background:#f3f2ee;border-top:1px solid rgba(21,23,43,.1)}
.dwp-more svg{width:14px;height:14px}
.dwp{--di:#06081a;--dm:#585c76;--dl:#e2e2de;--db:#2a3fff;align-self:stretch;margin-top:6vh;background:#fbfbf8;border-top:1px solid var(--dl);color:var(--di);font:450 16px/1.45 "Geist",system-ui,sans-serif}
.dwp a{color:inherit}
.dwp-w{max-width:1120px;margin:0 auto;padding:56px 32px 64px}
.dwp-top{display:grid;grid-template-columns:minmax(0,1fr) 520px;gap:56px;align-items:start}
.dwp-k{font-size:15px;font-weight:520;color:var(--dm)}
.dwp-h1{font-size:44px;font-weight:620;letter-spacing:-.04em;line-height:1.02;margin-top:8px}
.dwp-sum{margin-top:14px;font-size:18px;line-height:1.45;color:#2a2d44;max-width:600px}
.dwp-rank{margin-top:10px;font-size:16px;color:#2a2d44}
.dwp-acts{display:flex;flex-wrap:wrap;gap:10px;margin-top:24px}
.dwp-b{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:1px solid var(--di);padding:11px 16px;font:560 15px/1.2 "Geist",system-ui,sans-serif;text-decoration:none;background:#fff;color:var(--di);cursor:pointer}
.dwp-b:hover{background:var(--di);color:#fff}
.dwp-b.solid{background:var(--db);border-color:var(--db);color:#fff}
.dwp-b.solid:hover{background:#1d2fe0;border-color:#1d2fe0}
.dwp-shot img{display:block;width:100%;height:auto;border:1px solid var(--dl)}
.dwp-shot figcaption{font-size:13px;color:var(--dm);margin-top:8px}
.dwp-cols{display:grid;grid-template-columns:1fr 1fr;gap:56px;margin-top:56px}
.dwp-h2{font-size:15px;font-weight:600;letter-spacing:-.01em}
.dwp-parts{margin-top:10px;border-top:1px solid var(--dl)}
.dwp-parts > div{padding:11px 0;border-bottom:1px solid var(--dl)}
.dwp-row{display:flex;justify-content:space-between;font-size:15px;font-weight:560}
.dwp-row span:last-child{font-variant-numeric:tabular-nums;color:var(--dm);font-weight:500}
.dwp-bar{height:6px;background:#eef0ff;margin-top:8px}
.dwp-bar i{display:block;height:100%;background:var(--db)}
.dwp-facts{margin-top:10px;display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--dl);border-left:1px solid var(--dl)}
.dwp-facts > div{border-right:1px solid var(--dl);border-bottom:1px solid var(--dl);padding:12px 14px;background:#fff}
.dwp-facts b{display:block;font:400 26px/1 "Geist Pixel","Geist",sans-serif}
.dwp-facts span{display:block;font-size:13px;color:var(--dm);margin-top:4px}
.dwp-note{font-size:13px;color:var(--dm);margin-top:10px}
.dwp-sec{margin-top:40px}
.dwp-cmp{list-style:none;margin-top:10px;border-top:1px solid var(--dl)}
.dwp-cmp li{display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-bottom:1px solid var(--dl);font-size:15px}
.dwp-cmp li span:last-child{color:var(--dm);text-align:right}
.dwp-cmp b{color:var(--di);font-weight:620}
.dwp-xp{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.dwp-xp a{border:1px solid #c9cad6;background:#fff;padding:7px 12px;font-size:14px;font-weight:540;text-decoration:none}
.dwp-xp a:hover{border-color:var(--di)}
.dwp-make{margin-top:40px;border:1px solid var(--dl);background:#fff;padding:18px 20px;font-size:15px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.dwp-make b{font-weight:620}
.dwp-ft{align-self:stretch;background:#fbfbf8;border-top:1px solid var(--dl);font:500 14px/1.4 "Geist",system-ui,sans-serif;color:var(--dm)}
.dwp-ft .dwp-w{padding:28px 32px 40px;display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap}
.dwp-ft nav{display:flex;flex-wrap:wrap;gap:8px 20px}
.dwp-ft a{text-decoration:none;color:var(--di)}
.dwp-ft a:hover{text-decoration:underline;text-underline-offset:.2em}
.dwp-ft .mk{height:13px;width:auto;color:var(--db);display:inline-block;vertical-align:-1px;margin-right:6px}
@media (max-width:960px){
  .dwp{margin-top:0}
  .dwp-w{padding:36px 20px 48px}
  .dwp-top,.dwp-cols{grid-template-columns:minmax(0,1fr);gap:32px}
  .dwp-h1{font-size:34px}
  .dwp-cols{margin-top:36px}
  .dwp-ft .dwp-w{padding:24px 20px 36px}
}
`;

const COPY_JS = `(function(){Array.prototype.forEach.call(document.querySelectorAll("[data-dwp-copy]"),function(b){b.addEventListener("click",function(){var v=b.getAttribute("data-dwp-copy"),l=b.textContent;
function ok(){b.textContent="copied";setTimeout(function(){b.textContent=l},1600)}
function fb(){var a=document.createElement("textarea");a.value=v;a.setAttribute("readonly","");a.style.cssText="position:fixed;top:0;opacity:0";document.body.appendChild(a);a.select();try{if(document.execCommand("copy"))ok()}catch(_){}a.remove()}
if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(v).then(ok,fb);else fb()})})})();`;

const DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

/** /u/:handle: the published story, with the profile below it. Null when the template hooks moved. */
export function profileStoryHtml(o: { e: Entry; rank: Rank; nonce: string; snap?: Snapshot; recruits?: number; crew?: CrewRow[]; shareUrl?: string }): string | null {
  const { e } = o;
  const p = e.payload;
  const handle = esc(e.handle);
  const name = esc(e.display || e.handle);
  // The share link carries the key, so friends who get it see the full story too.
  const url = o.shareUrl ?? `${ORIGIN}/u/${encodeURIComponent(e.handle)}`;
  const img = `${ORIGIN}/og/${encodeURIComponent(e.handle)}.png?v=${e.updated_at.toString(36)}`;
  const xText = `my ${p.year} devwrap score is ${p.score.total}. ${p.score.tier}, ${p.archetype.name.toLowerCase()}. what's yours? npx devwrap`;
  const xHref = `https://x.com/intent/post?text=${encodeURIComponent(xText)}&url=${encodeURIComponent(url)}`;
  const title = `${e.handle}'s devwrap ${p.year}: ${p.archetype.name.toLowerCase()}, score ${p.score.total}`;

  const parts = p.score.parts
    .map((q) => `<div><div class="dwp-row"><span>${esc(q.id)}</span><span>${q.points} / ${q.max}</span></div><div class="dwp-bar"><i style="width:${Math.round((q.points / q.max) * 100)}%"></i></div></div>`)
    .join("");
  const facts: [string, string][] = [
    [fmt(p.totals.prompts), "prompts"],
    ...(p.totals.costUSD > 0 ? ([["$" + fmt(p.totals.costUSD), "credits burnt, full api price"]] as [string, string][]) : []),
    [fmt(p.totals.hours), "hours with agents"],
    [fmt(p.totals.activeDays), "active days"],
    [p.streak ? fmt(p.streak.days) : "0", "day streak"],
    [fmt(p.rage.count), "rage prompts"],
    [String(p.bot.score), "bot score, " + p.bot.band],
  ];
  if (p.git) facts.push([fmt(p.git.commits), "commits"]);
  if (p.split) facts.push([p.split.agentPct + "%", "lines by agents"]);
  const agents = p.agents.map((a) => AGENT_NAMES[a.id] ?? a.id).join(", ");
  const cmp = compareRows(p, o.snap);
  const links = exploreLinks(p, o.snap);

  const after = `<a class="dwp-more" href="#about">more about ${name}'s devwrap ${DOWN}</a>
<section class="dwp" id="about" aria-labelledby="dwp-h">
<div class="dwp-w">
  <div class="dwp-top">
    <div>
      <div class="dwp-k">${whoLine(e)}</div>
      <h1 class="dwp-h1" id="dwp-h">${name}'s ${p.year}: ${p.score.total} points, ${esc(p.score.tier)}.</h1>
      <p class="dwp-sum">${esc(profileSentence(e.display || e.handle, p))}</p>
      <p class="dwp-rank">${rankLine(e, o.rank)}</p>
      ${agents ? `<p class="dwp-rank">with ${esc(agents)}${p.topModels.length ? `. top models: ${esc(p.topModels.join(", "))}` : ""}.</p>` : ""}
      <div class="dwp-acts"><button class="dwp-b solid" type="button" data-dwp-copy="${esc(url)}">copy link</button><a class="dwp-b" href="${esc(xHref)}" target="_blank" rel="noopener">post on x</a><a class="dwp-b" href="/u/${handle}/vs">duel ${name}</a></div>
    </div>
    <figure class="dwp-shot"><img src="${esc(img.slice(ORIGIN.length))}" width="1200" height="630" loading="lazy" decoding="async" alt="${handle}'s devwrap ${p.year} card: ${esc(p.archetype.name.toLowerCase())}, score ${p.score.total}, ${esc(p.score.tier)}"><figcaption>the share card. <a href="/og/${encodeURIComponent(e.handle)}.png" download="${handle}-devwrap-${p.year}.png">download it</a>.</figcaption></figure>
  </div>
  <div class="dwp-cols">
    <div><h2 class="dwp-h2">score, part by part</h2><div class="dwp-parts">${parts}</div></div>
    <div><h2 class="dwp-h2">the numbers</h2><div class="dwp-facts">${facts.map(([n, l]) => `<div><b>${esc(n)}</b><span>${esc(l)}</span></div>`).join("")}</div>
    <p class="dwp-note">counts only. devwrap never sends prompts, code, file names or repo names.</p></div>
  </div>
  ${cmp ? `<div class="dwp-sec"><h2 class="dwp-h2">compared with the ${p.year} board</h2><ul class="dwp-cmp">${cmp.rows.map((r) => `<li><span>${esc(r.label)}</span><span><b>${r.value}</b> vs ${r.median} · ${r.rel}</span></li>`).join("")}</ul><p class="dwp-note">board medians from ${fmt(cmp.cards)} published cards.</p></div>` : ""}
  ${o.recruits || (o.crew && o.crew.length > 1) ? `<div class="dwp-sec">${socialHtml(o, { h2: "dwp-h2", note: "dwp-note", list: "dwp-cmp" })}</div>` : ""}
  ${links.length ? `<div class="dwp-sec"><h2 class="dwp-h2">explore</h2><div class="dwp-xp">${links.map((l) => `<a href="${esc(l.href)}">${esc(l.label)}</a>`).join("")}</div></div>` : ""}
  <div class="dwp-make"><span>make yours: <b>npx devwrap</b>. it runs on your machine. 0 bytes sent unless you publish or duel.</span><button class="dwp-b" type="button" data-dwp-copy="npx devwrap">copy npx devwrap</button></div>
</div>
</section>
<footer class="dwp-ft"><div class="dwp-w"><span>${MARK}devwrap by <a href="https://heedeo.com/?utm_source=devwrapped" rel="noopener">heedeo</a></span>
<nav aria-label="more"><a href="/#board">leaderboard</a><a href="/archetypes">archetypes</a><a href="/github-wrapped">github wrapped</a><a href="/#how">how it works</a><a href="https://github.com/heedeo/devwrap" rel="noopener">source</a></nav></div></footer>
<script nonce="${o.nonce}">${COPY_JS}</script>`;

  const ld = `<script type="application/ld+json" nonce="${o.nonce}">${JSON.stringify(profileLd(e)).replace(/</g, "\\u003c")}</script>`;
  return storyHtml({
    stats: publishedStats(p, e.display || e.handle),
    nonce: o.nonce,
    head: storyHead(
      {
        title,
        description: `${profileSentence(e.handle, p)} what's yours? npx devwrap`,
        url,
        image: img,
        imageAlt: `${e.handle}'s devwrap ${p.year} card: ${p.archetype.name}, score ${p.score.total}`,
        noindex: p.demo,
      },
      ld,
    ),
    css: STORY_CSS + SRT_CSS,
    after,
  });
}
