// 1200x630 PNG cards, rendered in the Worker with satori and resvg (WASM)
// through @cf-wasm/og. Fonts are bundled static TTFs (see scripts/fonts.py),
// and loadAdditionalAsset is a no-op, so rendering makes no network request.
import { render } from "@cf-wasm/og";
import type { SharePayload } from "../../src/share";
import g450 from "../fonts/Geist-450.ttf";
import g550 from "../fonts/Geist-550.ttf";
import g650 from "../fonts/Geist-650.ttf";
import pixel from "../fonts/GeistPixel-Square.ttf";
import { artDataUri } from "./art";
import { cardStats, verdictOf } from "./card";
import { GRAIN_URL, SITE } from "./html";

type Node = { type: string; props: Record<string, unknown> };
type Child = Node | string | null | false;
function h(type: string, style: Record<string, unknown>, ...children: Child[]): Node {
  const kids = children.filter((c): c is Node | string => c !== null && c !== false);
  return { type, props: { style: { display: "flex", ...style }, children: kids.length === 1 ? kids[0] : kids } };
}
function img(src: string, style: Record<string, unknown>): Node {
  return { type: "img", props: { src, style } };
}

const INK = "#06081a";
const MUTE = "#585c76";
const BLUE = "#2a3fff";
const LINE = "#dfe1f0";
const markUri = (color: string) =>
  "data:image/svg+xml;base64," +
  btoa(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -14 532 478"><g fill="${color}" stroke="${color}" stroke-width="22" stroke-linejoin="round"><path d="M33 11H344L492 141V282L367 212V124H33Z"/><path d="M33 11H344L492 141V282L367 212V124H33Z" transform="rotate(180 252 225)"/></g></svg>`,
  );
const mark = (color: string, height: number) => img(markUri(color), { width: Math.round((height * 532) / 478), height });
const blue = { backgroundColor: BLUE, backgroundImage: GRAIN_URL, backgroundSize: "180px 180px", backgroundRepeat: "repeat" };

const FONTS = [
  { name: "Geist", data: g450, weight: 400 as const, style: "normal" as const },
  { name: "Geist", data: g550, weight: 500 as const, style: "normal" as const },
  { name: "Geist", data: g650, weight: 700 as const, style: "normal" as const },
  { name: "Geist Pixel", data: pixel, weight: 400 as const, style: "normal" as const },
];

async function png(node: Node): Promise<Uint8Array> {
  const r = await render(node as never, {
    width: 1200,
    height: 630,
    defaultFont: g450 as never,
    fonts: FONTS as never,
    loadAdditionalAsset: () => undefined,
  }).asPng();
  return r.image;
}

function footer(color: string, mute: string): Node {
  return h(
    "div",
    { justifyContent: "space-between", alignItems: "center", fontSize: 22, color: mute, fontWeight: 500 },
    h("div", { alignItems: "center", gap: 10, color }, mark(color === INK ? BLUE : color, 22), h("div", { fontSize: 25, letterSpacing: "-0.045em" }, "heedeo")),
    h("div", {}, h("span", { color, fontWeight: 700 }, "npx devwrapped"), h("span", { marginLeft: 10 }, `· ${SITE}`)),
  );
}

export async function profileCard(handle: string, p: SharePayload): Promise<Uint8Array> {
  const stats = cardStats(p);
  const v = verdictOf(p.bot.score);
  const name = p.archetype.name;
  const nameSize = name.length > 22 ? 56 : 68;
  const left = h(
    "div",
    { ...blue, width: 500, height: 630, flexDirection: "column", position: "relative", padding: "40px 40px" },
    h("div", { alignItems: "center", gap: 10, color: "#fff", fontSize: 24, fontWeight: 500 }, mark("#fff", 24), h("div", { letterSpacing: "-0.045em", fontSize: 27 }, "heedeo"), h("div", { opacity: 0.75, marginLeft: 4 }, `· wrapped ${p.year}`)),
    h("div", { flex: 1, alignItems: "center", justifyContent: "center" }, img(artDataUri(p.archetype.id), { width: 384, height: 288 })),
  );
  const right = h(
    "div",
    { flex: 1, height: 630, flexDirection: "column", backgroundColor: "#fbfbf8", padding: "44px 56px 36px 84px", color: INK },
    h("div", { fontSize: 24, color: MUTE, fontWeight: 500 }, `${handle}'s ${p.year} archetype`),
    h("div", { fontSize: nameSize, fontWeight: 700, letterSpacing: "-0.045em", lineHeight: 1, marginTop: 10 }, name),
    h("div", { fontSize: 26, color: "#2a2d44", marginTop: 14 }, `shipped as ${p.shipped.title}.`),
    h("div", { flex: 1 }),
    h(
      "div",
      { ...blue, alignItems: "center", justifyContent: "space-between", padding: "14px 22px", color: "#fff" },
      h("div", { alignItems: "flex-end" }, h("div", { fontFamily: "Geist Pixel", fontSize: 104, lineHeight: 0.86 }, String(p.score.total)), h("div", { fontSize: 22, fontWeight: 700, opacity: 0.75, marginLeft: 6 }, "/100")),
      h("div", { flexDirection: "column", alignItems: "flex-end" }, h("div", { fontSize: 34, fontWeight: 700, letterSpacing: "-0.03em" }, p.score.tier), h("div", { fontSize: 18, opacity: 0.8, marginTop: 2 }, "devwrapped score")),
    ),
    h(
      "div",
      { borderLeft: `1px solid ${LINE}` },
      ...stats.map(([n, l]) =>
        h(
          "div",
          { flex: 1, flexDirection: "column", borderRight: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}`, padding: "14px 18px 16px" },
          h("div", { fontFamily: "Geist Pixel", fontSize: 44, lineHeight: 1 }, n),
          h("div", { fontSize: 19, color: MUTE, marginTop: 6 }, l),
        ),
      ),
    ),
    h("div", { height: 34 }),
    footer(INK, MUTE),
  );
  const stamp = h(
    "div",
    {
      position: "absolute", left: 436, top: 452, width: 132, height: 132, borderRadius: 66, border: "4px solid #ff5a1f",
      backgroundColor: "#fbfbf8", color: "#ff5a1f", flexDirection: "column", alignItems: "center", justifyContent: "center",
      transform: "rotate(-12deg)",
    },
    h("div", { fontSize: v === "challenge" ? 21 : 30, fontWeight: 700, letterSpacing: "-0.03em", lineHeight: 1 }, v),
    h("div", { fontSize: 12, fontWeight: 500, marginTop: 5 }, "heedeo verdict"),
  );
  return png(h("div", { width: 1200, height: 630, fontFamily: "Geist", position: "relative" }, left, right, stamp));
}

export async function homeCard(): Promise<Uint8Array> {
  return png(
    h(
      "div",
      { ...blue, width: 1200, height: 630, flexDirection: "column", padding: "52px 64px 44px", color: "#fff", fontFamily: "Geist" },
      h("div", { alignItems: "center", gap: 12, fontSize: 28 }, mark("#fff", 28), h("div", { letterSpacing: "-0.045em", fontSize: 31, fontWeight: 500 }, "heedeo"), h("div", { opacity: 0.75, fontWeight: 500 }, "· devwrapped")),
      h("div", { fontSize: 112, fontWeight: 700, letterSpacing: "-0.05em", marginTop: 70, lineHeight: 1 }, "npx devwrapped"),
      h("div", { fontSize: 40, fontWeight: 500, letterSpacing: "-0.03em", marginTop: 26, color: "#d8dcff" }, "your year with ai coding agents, as a story."),
      h("div", { flex: 1 }),
      h(
        "div",
        { justifyContent: "space-between", alignItems: "flex-end" },
        h("div", { fontSize: 28, fontWeight: 500, maxWidth: 640, lineHeight: 1.25 }, "runs on your machine. 0 bytes sent unless you publish."),
        h("div", { fontSize: 24, opacity: 0.8, fontWeight: 500 }, SITE),
      ),
    ),
  );
}

export interface GithubCardData {
  login: string;
  year: number;
  headline: string;
  stats: [string, string][];
}

// The v3 story palette (src/page/template.html): warm cream, navy ink and
// loud colors. Lime is left out: it has too little contrast on cream.
const CREAM = "#f6f1e7";
const NAVY = "#070a1f";
const HOT = ["#2a3fff", "#ff4d2e", "#8b5cff"];

export async function githubCard(d: GithubCardData): Promise<Uint8Array> {
  // Null counts never reach this card: d.stats holds known counts only.
  const stats = d.stats.slice(0, 3);
  const longest = Math.max(0, ...stats.map(([n]) => n.length));
  const numSize = stats.length === 1 ? 260 : longest <= 3 ? 190 : longest <= 4 ? 160 : 128;
  const title = d.headline.endsWith(".") ? d.headline : d.headline + ".";
  const titleSize = stats.length ? (title.length > 26 ? 60 : 76) : title.length > 26 ? 96 : 120;
  return png(
    h(
      "div",
      { width: 1200, height: 630, fontFamily: "Geist", backgroundColor: CREAM, color: NAVY, flexDirection: "column", padding: "48px 60px 44px" },
      h(
        "div",
        { justifyContent: "space-between", alignItems: "center", fontSize: 24, fontWeight: 500 },
        h("div", { alignItems: "center", gap: 10 }, mark(BLUE, 24), h("div", { letterSpacing: "-0.045em", fontSize: 27 }, "devwrapped"), h("div", { color: "#6b6658", marginLeft: 4 }, `· github ${d.year}`)),
        h("div", { color: "#6b6658" }, `github.com/${d.login}`),
      ),
      h("div", { fontSize: titleSize, fontWeight: 700, letterSpacing: "-0.05em", lineHeight: 0.98, marginTop: stats.length ? 34 : 120, maxWidth: 1080 }, title),
      h("div", { flex: 1 }),
      stats.length > 0 &&
        h(
          "div",
          { gap: 56, alignItems: "flex-end" },
          ...stats.map(([n, l], i) =>
            h(
              "div",
              { flexDirection: "column" },
              h("div", { fontFamily: "Geist Pixel", fontSize: numSize, lineHeight: 0.82, color: HOT[i] }, n),
              h("div", { fontSize: 24, fontWeight: 500, marginTop: 14, color: NAVY }, l),
            ),
          ),
        ),
      h("div", { height: 40 }),
      h(
        "div",
        { justifyContent: "space-between", alignItems: "center", fontSize: 26, fontWeight: 700, borderTop: `2px solid ${NAVY}`, paddingTop: 18 },
        h("div", { letterSpacing: "-0.03em" }, SITE),
        h("div", { fontWeight: 500, color: "#6b6658", fontSize: 22 }, "what's yours? npx devwrapped"),
      ),
    ),
  );
}
