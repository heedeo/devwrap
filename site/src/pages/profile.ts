// /u/:handle: the archetype trading card, plus the score breakdown.
import { artSvg } from "../art";
import { AGENT_NAMES, cardStats, verdictOf } from "../card";
import type { Entry } from "../db";
import { profileSentence } from "../agent";
import { archetypeInfo, hubForAgent } from "../hubs";
import { MIN_CARDS, median, modelGroups, modelSlug, type Snapshot } from "../snapshot";
import { MARK, ORIGIN, SITE, esc, fmt, page } from "../html";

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

/** "compare with the board" lines. Only with enough cards for a median to mean something. */
function compare(p: Entry["payload"], snap: Snapshot | undefined): string {
  if (!snap || snap.year !== p.year || snap.cards.length < MIN_CARDS) return "";
  const rows: [string, number, number | null, string][] = [
    ["prompts", p.totals.prompts, median(snap.cards.map((c) => c.prompts)), ""],
    ["hours with agents", p.totals.hours, median(snap.cards.map((c) => c.hours)), ""],
    ["longest streak", p.streak?.days ?? 0, median(snap.cards.map((c) => c.streak)), " days"],
    ["score", p.score.total, median(snap.cards.map((c) => c.score)), ""],
  ];
  const lines = rows
    .filter(([, , m]) => m != null && m > 0)
    .map(([l, v, m, u]) => {
      const x = v / (m as number);
      const rel = x >= 1.5 ? `${x.toFixed(1)}x the median` : x <= 0.67 ? "below the median" : "near the median";
      return `<li><span>${esc(l)}</span><span><b>${fmt(v)}${u}</b> vs ${fmt(m as number)}${u} · ${rel}</span></li>`;
    });
  return lines.length ? `<h2 class="sub">compared with the ${p.year} board</h2><ul class="cmp">${lines.join("")}</ul><p class="note">board medians from ${fmt(snap.cards.length)} published cards.</p>` : "";
}

function explore(p: Entry["payload"], snap: Snapshot | undefined): string {
  const links: string[] = [];
  const arch = archetypeInfo(p.archetype.id);
  if (arch) links.push(`<a href="/archetypes/${arch.id}">${esc(arch.name.toLowerCase())}</a>`);
  const seen = new Set<string>();
  for (const a of p.agents) {
    const h = a.prompts > 0 ? hubForAgent(a.id) : null;
    if (h && !seen.has(h.slug)) {
      seen.add(h.slug);
      links.push(`<a href="/${h.slug}">${esc(h.name)} wrapped</a>`);
    }
  }
  const groups = snap ? modelGroups(snap) : [];
  for (const m of p.topModels) {
    const g = groups.find((x) => x.slug === modelSlug(m));
    if (g) links.push(`<a href="/models/${g.slug}">${esc(g.name)} users</a>`);
  }
  return links.length ? `<h2 class="sub">explore</h2><div class="xp">${links.join("")}</div>` : "";
}

export function profilePage(o: { e: Entry; rank: { rank: number; of: number }; nonce: string; snap?: Snapshot }): string {
  const { e } = o;
  const p = e.payload;
  const handle = esc(e.handle);
  const stats = cardStats(p);
  const v = verdictOf(p.bot.score);
  const url = `${ORIGIN}/u/${encodeURIComponent(e.handle)}`;
  const xText = `my ${p.year} devwrap score is ${p.score.total}. ${p.score.tier}, ${p.archetype.name.toLowerCase()}. what's yours? npx devwrap`;
  const xHref = `https://x.com/intent/post?text=${encodeURIComponent(xText)}&url=${encodeURIComponent(url)}`;

  const card = `<article class="card" aria-label="${handle}'s devwrap card">
  <div class="art blue"><div class="tag">${MARK}<b>heedeo</b><span>· wrapped ${p.year}</span></div><div class="pic">${artSvg(p.archetype.id)}</div></div>
  <div class="fb">
    <div class="stamp" style="--fs:${v === "challenge" ? "15px" : "22px"}" aria-label="heedeo verdict ${v}"><div><b>${v}</b><small>heedeo verdict</small></div></div>
    <div class="k">${handle}'s ${p.year} archetype</div>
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
  <div class="k">${handle}${e.x_handle ? ` · <a href="https://x.com/${esc(e.x_handle)}" rel="noopener">@${esc(e.x_handle)}</a>` : ""}</div>
  <h1 class="h2">${handle}'s ${p.year}: ${p.score.total} points, ${esc(p.score.tier)}.</h1>
  <p class="sum">${esc(profileSentence(e.handle, p))}</p>
  <p class="rank">${p.demo ? "demo card. it stays off the board." : `rank ${fmt(o.rank.rank)} of ${fmt(o.rank.of)} on the ${p.year} board.`}</p>
  <div class="parts">${parts}</div>
  <div class="facts">${facts.map(([n, l]) => `<div><div class="px">${esc(n)}</div><div class="sm">${esc(l)}</div></div>`).join("")}</div>
  ${agents ? `<p class="rank" style="font-size:15px;margin-top:18px">with ${esc(agents)}${p.topModels.length ? `. top models: ${esc(p.topModels.join(", "))}` : ""}.</p>` : ""}
  ${compare(p, o.snap)}
  ${explore(p, o.snap)}
  <div class="acts"><a class="btn solid" href="${esc(xHref)}" target="_blank" rel="noopener">post on x</a><a class="btn" href="/#board">see the board</a></div>
  <div class="make">make yours: <b>npx devwrap</b>. it runs on your machine. 0 bytes sent unless you publish.</div>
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
      ld: [
        {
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
        },
      ],
    },
    body,
    { css: CSS, nonce: o.nonce },
  );
}

export function notFoundPage(nonce: string, what = "no card here."): string {
  return page(
    { title: "not found · devwrap", description: "this page does not exist.", path: "/404", noindex: true },
    `<main class="wrap" style="padding-top:96px"><div class="k">404</div><h1 class="h1" style="margin-top:10px">${esc(what)}</h1><p class="lede" style="margin-top:16px">make your own card: run <b>npx devwrap</b>.</p><p style="margin-top:28px"><a class="btn" href="/">back to the leaderboard</a></p></main>`,
    { nonce },
  );
}
