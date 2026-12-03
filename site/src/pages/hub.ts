// pSEO pages: agent hubs (/claude-code-wrapped ...), archetypes (/archetypes,
// /archetypes/:id) and models (/models/:slug). Every number comes from the
// board snapshot. A block with no data is left out, never shown as 0.
// Archetype and model pages with fewer than MIN_CARDS cards get noindex and
// stay out of the sitemap. Agent hubs are always indexable: the how-to stands alone.
import { AGENT_NAMES } from "../card";
import { AGENT_HUBS, ARCHETYPE_INFO, type AgentHub, type ArchetypeInfo } from "../hubs";
import { ORIGIN, esc, fmt, page } from "../html";
import { faqLd, type QA } from "../seo";
import { MIN_CARDS, agentPrompts, median, modelGroups, topArchetypes, usesAgent, type Card, type ModelGroup, type Snapshot } from "../snapshot";

const CSS = `
.hb{padding-top:48px}
.hb-hero{border:1px solid var(--line);background:var(--paper);padding:48px 48px 44px}
.hb-hero .h1{margin-top:12px}
.hb-hero .lede{margin-top:16px;max-width:640px}
.hb-hero .quote{margin-top:18px;font-size:24px;font-weight:560;letter-spacing:-.025em;line-height:1.25;max-width:720px;color:var(--blue)}
.cmd{margin-top:28px;display:flex;align-items:stretch;border:1px solid var(--ink);max-width:440px}
.cmd code{flex:1;font-family:"Geist",sans-serif;font-size:26px;font-weight:600;letter-spacing:-.03em;padding:12px 18px;white-space:nowrap}
.cmd code i{font-style:normal;color:var(--blue)}
.cmd button{border-left:1px solid var(--ink);padding:0 20px;font-size:15px;font-weight:560;min-width:84px}
.cmd button:hover{background:var(--ink);color:#fff}
.hb-hero form{margin-top:28px;max-width:480px}
.sec{margin-top:72px}
.sec .h2{margin-top:6px}
.sec > p.mute{margin-top:10px;max-width:680px}
.reads{list-style:none;margin-top:22px;border-top:1px solid var(--line)}
.reads li{padding:14px 0;border-bottom:1px solid var(--line);font-size:16px}
.agg{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin-top:24px;border-top:1px solid var(--line);border-left:1px solid var(--line);background:var(--paper)}
.agg > div{padding:18px 20px 20px;border-right:1px solid var(--line);border-bottom:1px solid var(--line);min-width:0}
.agg .px{font-size:44px;line-height:1;overflow-wrap:anywhere}
.agg .tx{font-size:20px;font-weight:600;letter-spacing:-.02em;line-height:1.15}
.agg .sm{font-size:14px;color:var(--mute);margin-top:8px}
.agg a{text-decoration:none}
.agg a:hover{text-decoration:underline;text-underline-offset:.2em}
table.cards{width:100%;border-collapse:collapse;margin-top:24px;background:var(--paper);border:1px solid var(--line)}
.cards th{text-align:left;font-size:13px;font-weight:540;color:var(--mute);padding:12px 20px;border-bottom:1px solid var(--line)}
.cards td{padding:13px 20px;border-bottom:1px solid var(--line);font-size:16px}
.cards tr:last-child td{border-bottom:0}
.cards td.rk{width:64px;color:var(--mute);font-variant-numeric:tabular-nums}
.cards td.hd a{font-weight:600;text-decoration:none}
.cards td.hd a:hover{text-decoration:underline;text-underline-offset:.2em}
.cards .r{text-align:right}
.cards td.r .px{font-size:26px;line-height:1}
.qa{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));margin-top:24px;border-top:1px solid var(--line);border-left:1px solid var(--line);background:var(--paper)}
.qa > div{padding:22px 26px 24px;border-right:1px solid var(--line);border-bottom:1px solid var(--line)}
.qa h3{font-size:17px;font-weight:600;letter-spacing:-.02em}
.qa p{font-size:15px;color:var(--mute);margin-top:8px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}
.chips a{display:inline-flex;align-items:center;gap:8px;border:1px solid #c9cad6;background:var(--paper);padding:9px 14px;font-size:15px;font-weight:540;text-decoration:none}
.chips a:hover{border-color:var(--ink)}
.chips a[aria-current]{background:var(--ink);border-color:var(--ink);color:#fff}
.chips a small{color:var(--mute);font-weight:500}
.chips a[aria-current] small{color:#c9cad6}
.arch{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));margin-top:24px;border-top:1px solid var(--line);border-left:1px solid var(--line);background:var(--paper)}
.arch a{display:block;padding:22px 26px;border-right:1px solid var(--line);border-bottom:1px solid var(--line);text-decoration:none}
.arch a:hover{background:var(--soft)}
.arch b{display:block;font-size:20px;font-weight:600;letter-spacing:-.025em}
.arch span{display:block;font-size:15px;color:var(--mute);margin-top:4px}
.arch small{display:block;font-size:14px;color:var(--blue);font-weight:560;margin-top:10px}
@media (max-width:900px){
  .hb{padding-top:20px}
  .hb-hero{padding:28px 20px}
  .hb-hero .quote{font-size:20px}
  .cmd code{font-size:22px;padding:12px 14px}
  .agg{grid-template-columns:repeat(2,minmax(0,1fr))}
  .agg .px{font-size:34px}
  .cards th,.cards td{padding:11px 12px}
  .cards td.rk{width:36px}
  .cards .hide{display:none}
  .qa,.arch{grid-template-columns:minmax(0,1fr)}
  .qa > div{padding:20px}
  .arch a{padding:20px}
  .sec{margin-top:56px}
}
`;

const COPY_JS = (n: string) => `<script nonce="${n}">
document.querySelectorAll("[data-copy]").forEach(function(b){b.addEventListener("click",function(){if(!navigator.clipboard)return;navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function(){b.textContent="copied";setTimeout(function(){b.textContent="copy"},1500)},function(){})})});
</script>`;

const CMD = `<div class="cmd"><code><i>npx</i> devwrap</code><button type="button" data-copy="npx devwrap">copy</button></div>`;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const lc = (s: string) => s.toLowerCase();

function cardTable(cards: Card[], extra?: { label: string; value: (c: Card) => string }): string {
  if (!cards.length) return "";
  return `<table class="cards"><thead><tr><th>rank</th><th>handle</th><th class="hide">archetype</th>${extra ? `<th class="r hide">${esc(extra.label)}</th>` : ""}<th class="r">score</th></tr></thead><tbody>${cards
    .slice(0, 10)
    .map(
      (c, i) =>
        `<tr><td class="rk">${i + 1}</td><td class="hd"><a href="/u/${esc(c.handle)}">${esc(c.handle)}</a></td><td class="hide"><a href="/archetypes/${esc(c.archetype_id)}">${esc(lc(c.archetype_name))}</a></td>${extra ? `<td class="r hide">${esc(extra.value(c))}</td>` : ""}<td class="r"><span class="px">${c.score}</span></td></tr>`,
    )
    .join("")}</tbody></table>`;
}

function aggBlock(cells: string[]): string {
  return cells.length ? `<div class="agg">${cells.join("")}</div>` : "";
}
const num = (v: string, label: string) => `<div><div class="px">${esc(v)}</div><div class="sm">${esc(label)}</div></div>`;
const txt = (html: string, label: string) => `<div><div class="tx">${html}</div><div class="sm">${esc(label)}</div></div>`;

/** Aggregates for a set of cards: count, median prompts, median score, top archetypes. Empty when there are no cards. */
function groupStats(cards: Card[], promptsOf: (c: Card) => number, promptsLabel: string): string[] {
  if (!cards.length) return [];
  const top = topArchetypes(cards, 2);
  return [
    num(fmt(cards.length), cards.length === 1 ? "published card" : "published cards"),
    num(fmt(median(cards.map(promptsOf)) ?? 0), promptsLabel),
    num(String(median(cards.map((c) => c.score)) ?? 0), "median score"),
    txt(top.map((a) => `<a href="/archetypes/${esc(a.id)}">${esc(lc(a.name))}</a> (${a.count})`).join("<br>"), top.length > 1 ? "top archetypes" : "top archetype"),
  ];
}

function faqBlock(items: QA[]): string {
  return `<section class="sec"><div class="k">faq</div><h2 class="h2">questions, answered.</h2><div class="qa">${items.map(([q, a]) => `<div><h3>${esc(q)}</h3><p>${esc(a)}</p></div>`).join("")}</div></section>`;
}

export function hubChips(snap: Snapshot, current = ""): string {
  return `<div class="chips">${AGENT_HUBS.map((h) => {
    const n = h.ids.length ? snap.cards.filter((c) => h.ids.some((id) => usesAgent(c, id))).length : 0;
    return `<a href="/${h.slug}"${h.slug === current ? ' aria-current="page"' : ""}>${esc(h.name)} wrapped${n ? ` <small>${fmt(n)}</small>` : ""}</a>`;
  }).join("")}</div>`;
}

export function hubCards(snap: Snapshot, hub: AgentHub): Card[] {
  return hub.ids.length ? snap.cards.filter((c) => hub.ids.some((id) => usesAgent(c, id))) : [];
}

export function agentHubPage(hub: AgentHub, snap: Snapshot, nonce: string): string {
  const y = snap.year;
  const cards = hubCards(snap, hub);
  const isGh = hub.ids.length === 0;
  const promptsOf = (c: Card) => hub.ids.reduce((s, id) => s + agentPrompts(c, id), 0);
  const stats = groupStats(cards, promptsOf, `median ${hub.name} prompts`);
  const hero = isGh
    ? `<form action="/github" method="get"><div class="field"><span>github.com/</span><input name="u" required maxlength="39" pattern="[A-Za-z0-9\\-]{1,39}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="username" aria-label="github username"><button type="submit">wrap it</button></div></form>`
    : CMD;
  const lede = isGh
    ? `your public github year as a story: commits, pull requests, streaks and top repos. enter a username, or run npx devwrap to put it next to your ai coding year.`
    : `your ${y} with ${hub.name}, as a story: prompts, hours, streak, archetype and a score out of 100. one command, on your machine. 0 bytes sent unless you publish or duel.`;

  const body = `<main class="wrap hb">
<section class="hb-hero">
  <div class="k">devwrap for ${esc(hub.name)}</div>
  <h1 class="h1">${esc(hub.name)} wrapped ${y}</h1>
  <p class="lede">${esc(lede)}</p>
  ${hero}
</section>
<section class="sec">
  <div class="k">what devwrap reads</div>
  <h2 class="h2">${isGh ? "where the github data comes from" : `${esc(hub.name)} history, read on your machine`}</h2>
  <ul class="reads">${hub.reads.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
</section>
${
  stats.length
    ? `<section class="sec"><div class="k">${y} board</div><h2 class="h2">${esc(hub.name)} users on devwrap</h2><p class="mute">from published cards that used ${esc(hub.name)}. updated every 10 minutes.</p>${aggBlock(stats)}${cardTable(cards, { label: `${hub.name} prompts`, value: (c) => fmt(promptsOf(c)) })}</section>`
    : ""
}
${faqBlock(hub.faq)}
<section class="sec"><div class="k">more</div><h2 class="h2">wrapped for every agent</h2>${hubChips(snap, hub.slug)}</section>
</main>${COPY_JS(nonce)}`;

  return page(
    {
      title: `${hub.name} wrapped ${y} · devwrap`,
      description: isGh
        ? `github wrapped ${y}: a story of any public github year. no terminal needed. or run npx devwrap for your ai coding year.`
        : `${hub.name} wrapped ${y}: npx devwrap turns your ${hub.name} history into a story of your year, on your machine.${cards.length ? ` ${fmt(cards.length)} ${cards.length === 1 ? "card" : "cards"} published.` : ""}`,
      path: `/${hub.slug}`,
      ld: [faqLd(hub.faq), breadcrumb([[`${hub.name} wrapped`, `/${hub.slug}`]])],
    },
    body,
    { css: CSS, nonce },
  );
}

function breadcrumb(items: [string, string][]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [["devwrap", "/"], ...items].map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: ORIGIN + path })),
  };
}

export function archetypeIndexPage(snap: Snapshot, nonce: string): string {
  const total = snap.cards.length;
  const counts = new Map<string, number>();
  for (const c of snap.cards) counts.set(c.archetype_id, (counts.get(c.archetype_id) ?? 0) + 1);
  const body = `<main class="wrap hb">
<section class="hb-hero">
  <div class="k">devwrap archetypes</div>
  <h1 class="h1">the 10 ai coding archetypes</h1>
  <p class="lede">devwrap gives every year one archetype, from how you worked with your agents. the strongest trait wins. find yours with npx devwrap.</p>
  ${CMD}
</section>
<section class="sec"><div class="k">${snap.year} board</div><h2 class="h2">every archetype${total ? `, ${fmt(total)} cards` : ""}</h2>
<div class="arch">${ARCHETYPE_INFO.map((a) => {
    const n = counts.get(a.id) ?? 0;
    return `<a href="/archetypes/${a.id}"><b>${esc(lc(a.name))}</b><span>${esc(a.line)}</span>${n ? `<small>${fmt(n)} ${n === 1 ? "card" : "cards"}, ${pct(n, total)}% of the board</small>` : ""}</a>`;
  }).join("")}</div></section>
</main>${COPY_JS(nonce)}`;
  return page(
    {
      title: `the 10 ai coding archetypes · devwrap ${snap.year}`,
      description: "the night shift, the marathoner, the delegator and 7 more. how devwrap picks your ai coding archetype, and how common each one is.",
      path: "/archetypes",
      noindex: total < MIN_CARDS,
      ld: [breadcrumb([["archetypes", "/archetypes"]])],
    },
    body,
    { css: CSS, nonce },
  );
}

export function archetypeCards(snap: Snapshot, id: string): Card[] {
  return snap.cards.filter((c) => c.archetype_id === id);
}

export function archetypePage(a: ArchetypeInfo, snap: Snapshot, nonce: string): string {
  const cards = archetypeCards(snap, a.id);
  const total = snap.cards.length;
  const stats = cards.length
    ? [
        num(fmt(cards.length), cards.length === 1 ? "published card" : "published cards"),
        num(`${pct(cards.length, total)}%`, `of the ${snap.year} board`),
        num(fmt(median(cards.map((c) => c.prompts)) ?? 0), "median prompts"),
        num(String(median(cards.map((c) => c.score)) ?? 0), "median score"),
      ]
    : [];
  const name = lc(a.name);
  const body = `<main class="wrap hb">
<section class="hb-hero">
  <div class="k">devwrap archetype</div>
  <h1 class="h1">${esc(name)}</h1>
  <p class="quote">${esc(a.line)}</p>
  <p class="lede">how you get it: ${esc(a.how)}</p>
  ${CMD}
</section>
${
  stats.length
    ? `<section class="sec"><div class="k">${snap.year} board</div><h2 class="h2">${esc(name)} cards</h2><p class="mute">from published cards. updated every 10 minutes.</p>${aggBlock(stats)}${cardTable(cards, { label: "streak", value: (c) => (c.streak ? `${fmt(c.streak)} days` : "") })}</section>`
    : ""
}
<section class="sec"><div class="k">more</div><h2 class="h2">every archetype</h2><div class="chips">${ARCHETYPE_INFO.map(
    (x) => `<a href="/archetypes/${x.id}"${x.id === a.id ? ' aria-current="page"' : ""}>${esc(lc(x.name))}</a>`,
  ).join("")}</div></section>
</main>${COPY_JS(nonce)}`;
  return page(
    {
      title: `${name}: a devwrap ${snap.year} archetype`,
      description: `${name}: ${a.line} how devwrap picks it: ${a.how}${cards.length ? ` ${fmt(cards.length)} published ${cards.length === 1 ? "card has" : "cards have"} it.` : ""}`,
      path: `/archetypes/${a.id}`,
      noindex: cards.length < MIN_CARDS,
      ld: [breadcrumb([["archetypes", "/archetypes"], [name, `/archetypes/${a.id}`]])],
    },
    body,
    { css: CSS, nonce },
  );
}

export function findModel(snap: Snapshot, slug: string): ModelGroup | null {
  return modelGroups(snap).find((g) => g.slug === slug) ?? null;
}

export function modelPage(g: ModelGroup, snap: Snapshot, nonce: string): string {
  const cards = g.cards;
  const total = snap.cards.length;
  const agentCount = new Map<string, number>();
  for (const c of cards) for (const a of c.agents) if (a.prompts > 0) agentCount.set(a.id, (agentCount.get(a.id) ?? 0) + 1);
  const topAgent = [...agentCount.entries()].sort((a, b) => b[1] - a[1])[0];
  const stats = [
    num(fmt(cards.length), cards.length === 1 ? "published card" : "published cards"),
    num(`${pct(cards.length, total)}%`, `of the ${snap.year} board`),
    num(fmt(median(cards.map((c) => c.prompts)) ?? 0), "median prompts"),
    num(String(median(cards.map((c) => c.score)) ?? 0), "median score"),
  ];
  const body = `<main class="wrap hb">
<section class="hb-hero">
  <div class="k">devwrap models</div>
  <h1 class="h1">${esc(g.name)} users on devwrap</h1>
  <p class="lede">published cards with ${esc(g.name)} among their top 3 models in ${snap.year}.${topAgent ? ` most of them ran it in ${esc(AGENT_NAMES[topAgent[0]] ?? topAgent[0])}.` : ""}</p>
  ${CMD}
</section>
<section class="sec"><div class="k">${snap.year} board</div><h2 class="h2">${esc(g.name)} cards</h2><p class="mute">updated every 10 minutes.</p>${aggBlock(stats)}${cardTable(cards)}</section>
</main>${COPY_JS(nonce)}`;
  return page(
    {
      title: `${g.name} users on devwrap ${snap.year}`,
      description: `${fmt(cards.length)} published devwrap ${cards.length === 1 ? "card has" : "cards have"} ${g.name} among their top models in ${snap.year}. median score ${median(cards.map((c) => c.score)) ?? 0}.`,
      path: `/models/${g.slug}`,
      noindex: cards.length < MIN_CARDS,
      ld: [breadcrumb([[`${g.name} users`, `/models/${g.slug}`]])],
    },
    body,
    { css: CSS, nonce },
  );
}
