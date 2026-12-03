// Pixel art for each archetype, ported from the v2 story page
// (src/page/template.html). The page is moving to generative art; when that
// lands, replace SCENES here and both the profile card and the OG card follow.
// Colour 1 is white, 2..4 are tints of the signature blue.

export const ART_W = 48;
export const ART_H = 36;
export const ART_C: Record<number, string> = { 1: "#ffffff", 2: "#aab6ff", 3: "#5c74ff", 4: "#d8dcff" };

class Grid {
  a: Uint8Array;
  constructor(public w: number, public h: number) {
    this.a = new Uint8Array(w * h);
  }
  p(x: number, y: number, v: number) {
    x = Math.round(x);
    y = Math.round(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.a[y * this.w + x] = v;
    return this;
  }
  rect(x: number, y: number, w: number, h: number, v: number) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.p(x + i, y + j, v);
    return this;
  }
  frame(x: number, y: number, w: number, h: number, v: number) {
    return this.rect(x, y, w, 1, v).rect(x, y + h - 1, w, 1, v).rect(x, y, 1, h, v).rect(x + w - 1, y, 1, h, v);
  }
  disc(cx: number, cy: number, r: number, v: number) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) this.p(cx + x, cy + y, v);
    return this;
  }
  ring(cx: number, cy: number, r: number, t: number, v: number) {
    const q = r - t;
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++) {
        const d = x * x + y * y;
        if (d <= r * r + r * 0.6 && d > q * q + q * 0.6) this.p(cx + x, cy + y, v);
      }
    return this;
  }
  line(x0: number, y0: number, x1: number, y1: number, v: number, t = 1) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 + 1;
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      const y = y0 + ((y1 - y0) * i) / n;
      this.rect(Math.round(x - (t - 1) / 2), Math.round(y - (t - 1) / 2), t, t, v);
    }
    return this;
  }
  dith(x: number, y: number, w: number, h: number, v: number, lvl: number) {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const X = x + i;
        const Y = y + j;
        if (lvl >= 0.5 ? (X + Y) % 2 === 0 : X % 2 === 0 && Y % 2 === 0) this.p(X, Y, v);
      }
    return this;
  }
  sprite(rows: string[], x: number, y: number, map: Record<string, number>, sc = 1) {
    rows.forEach((r, j) => {
      for (let i = 0; i < r.length; i++) {
        const c = r.charAt(i);
        if (map[c] != null) this.rect(x + i * sc, y + j * sc, sc, sc, map[c]);
      }
    });
    return this;
  }
}

const RUNNER = ["........###...", ".......#####..", ".......#####..", "........###...", "......####....", "....#######...", "...##.####.#..", "..##..####..##", "......####....", ".....##..##...", "....##....##..", "...##......##.", "..##........#.", ".##.........#.", "##.........##."];
const HEART = [".##...##.", "####.####", "#########", "#########", ".#######.", "..#####..", "...###...", "....#...."];
const ONE = { "#": 1 };

const SCENES: Record<string, (g: Grid) => void> = {
  "night-shift": (g) => {
    [[4, 3], [12, 6], [22, 2], [27, 7], [44, 15], [3, 11], [17, 1]].forEach((p, i) => g.p(p[0], p[1], i % 2 ? 4 : 1));
    g.disc(37, 9, 7, 1).disc(40, 7, 6, 0);
    g.frame(5, 13, 27, 19, 1).rect(5, 13, 27, 3, 1).p(7, 14, 0).p(9, 14, 0).p(11, 14, 0);
    g.sprite(["#..", ".#.", "#.."], 8, 19, ONE).rect(12, 20, 12, 1, 2).rect(8, 24, 18, 1, 2).rect(8, 27, 9, 1, 2).rect(18, 26, 2, 3, 1);
    g.rect(36, 25, 6, 7, 1).frame(42, 26, 3, 4, 1).p(38, 22, 4).p(39, 21, 4).p(39, 23, 4).p(40, 20, 4);
    g.dith(0, 33, 48, 3, 3, 0.5);
  },
  marathoner: (g) => {
    g.disc(41, 6, 3, 4);
    g.rect(1, 9, 9, 1, 2).rect(0, 15, 12, 1, 4).rect(3, 21, 8, 1, 2).rect(1, 26, 6, 1, 4);
    g.sprite(RUNNER, 15, 1, ONE, 2);
    g.rect(0, 32, 48, 1, 1);
    for (let x = 0; x < 48; x += 6) g.rect(x, 34, 3, 1, 2);
  },
  "multi-agent-juggler": (g) => {
    for (let i = 0; i < 6; i++)
      for (let t = 0; t < 14; t++) {
        const x = 17 + i * 2.8 + (i - 2.5) * t * 0.5 + Math.sin(t * 0.75 + i) * 1.4;
        g.rect(Math.round(x), 19 + t, t < 6 ? 2 : 1, 1, 1);
      }
    g.disc(24, 11, 9, 1).rect(19, 9, 3, 4, 0).rect(27, 9, 3, 4, 0).p(20, 11, 4).p(28, 11, 4);
    g.frame(2, 6, 5, 5, 1).rect(8, 0, 4, 4, 2).rect(36, 0, 4, 4, 4).frame(41, 6, 5, 5, 1);
    g.p(7, 3, 3).p(13, 2, 3).p(34, 2, 3).p(40, 3, 3);
  },
  delegator: (g) => {
    g.ring(24, 17, 14, 3, 1).disc(24, 17, 3, 1);
    g.line(24, 17, 11, 17, 1, 2).line(24, 17, 37, 17, 1, 2).line(24, 17, 24, 29, 1, 2);
    g.rect(21, 2, 6, 1, 4).p(24, 0, 4);
    g.dith(0, 33, 48, 3, 3, 0.5);
  },
  "polite-one": (g) => {
    g.rect(7, 4, 34, 22, 1).p(7, 4, 0).p(40, 4, 0).p(7, 25, 0).p(40, 25, 0);
    g.rect(13, 26, 7, 1, 1).rect(13, 27, 5, 1, 1).rect(13, 28, 3, 1, 1).rect(13, 29, 1, 1, 1);
    g.sprite(HEART, 15, 7, { "#": 3 }, 2);
    g.p(44, 6, 4).p(45, 5, 4).p(43, 5, 4).p(3, 20, 4).p(2, 30, 1);
  },
  novelist: (g) => {
    g.rect(5, 8, 18, 22, 1).rect(25, 8, 18, 22, 1).rect(23, 9, 2, 22, 2).p(5, 8, 0).p(42, 8, 0);
    for (let y = 12; y <= 26; y += 3) {
      g.rect(8, y, y % 2 ? 12 : 10, 1, 2);
      g.rect(28, y, y % 2 ? 10 : 12, 1, 2);
    }
    g.rect(37, 4, 3, 8, 4).p(38, 12, 4);
    g.dith(0, 33, 48, 3, 3, 0.5);
  },
  bulldozer: (g) => {
    g.rect(7, 25, 26, 7, 1).p(7, 25, 0).p(32, 25, 0).p(7, 31, 0).p(32, 31, 0);
    [11, 17, 23, 29].forEach((x) => g.rect(x, 27, 2, 3, 3));
    g.rect(11, 17, 19, 8, 1).frame(13, 9, 10, 8, 1).rect(14, 10, 8, 6, 2);
    g.rect(25, 11, 2, 6, 1).p(26, 8, 4).p(27, 6, 4).p(25, 5, 4);
    g.line(30, 21, 36, 23, 1, 2).line(37, 15, 41, 31, 1, 3);
    g.dith(42, 28, 6, 4, 2, 0.5).rect(0, 32, 48, 1, 2);
  },
  "weekend-warrior": (g) => {
    g.frame(5, 4, 38, 28, 1).rect(5, 4, 38, 5, 1).rect(12, 1, 2, 5, 4).rect(34, 1, 2, 5, 4);
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 7; c++) {
        const x = 8 + c * 5;
        const y = 11 + r * 5;
        if (c >= 5) g.rect(x, y, 3, 3, 1);
        else g.frame(x, y, 3, 3, 3);
      }
  },
  surgeon: (g) => {
    g.line(9, 3, 25, 11, 2, 3).line(25, 11, 38, 17, 1, 2).line(30, 14, 39, 18, 1, 1);
    const pts = [[0, 27], [14, 27], [17, 20], [20, 33], [23, 23], [25, 27], [48, 27]];
    for (let i = 1; i < pts.length; i++) g.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], 1, 1);
    g.dith(0, 34, 48, 2, 3, 0.5);
  },
  "pair-programmer": (g) => {
    g.frame(17, 5, 14, 11, 1).rect(19, 8, 7, 1, 2).rect(19, 11, 9, 1, 2).rect(23, 16, 2, 3, 1).rect(20, 19, 8, 1, 1);
    g.disc(7, 14, 4, 1).rect(2, 20, 11, 8, 1).p(2, 20, 0).p(12, 20, 0);
    g.disc(41, 14, 4, 1).rect(36, 20, 11, 8, 1).p(36, 20, 0).p(46, 20, 0);
    g.rect(9, 4, 6, 3, 4).p(13, 7, 4).rect(33, 4, 6, 3, 4).p(34, 7, 4);
    g.rect(0, 28, 48, 1, 1).dith(0, 30, 48, 6, 3, 0.25);
  },
  fallback: (g) => {
    g.line(24, 2, 24, 7, 1).disc(24, 2, 1, 1);
    g.rect(14, 7, 20, 16, 1).rect(18, 12, 4, 4, 0).rect(26, 12, 4, 4, 0).rect(20, 18, 8, 2, 2);
    g.rect(11, 12, 3, 5, 2).rect(34, 12, 3, 5, 2).rect(17, 24, 14, 8, 2).rect(21, 26, 6, 2, 1);
    g.dith(0, 33, 48, 3, 3, 0.5);
  },
};

const memo = new Map<string, string>();

/**
 * The scene as an SVG string, one rect per horizontal run of one colour.
 * viewBox is the grid, so it scales crisp with shape-rendering="crispEdges".
 */
export function artSvg(id: string): string {
  const hit = memo.get(id);
  if (hit) return hit;
  const g = new Grid(ART_W, ART_H);
  (SCENES[id] ?? SCENES.fallback)(g);
  let rects = "";
  for (let y = 0; y < ART_H; y++) {
    let x = 0;
    while (x < ART_W) {
      const v = g.a[y * ART_W + x];
      let e = x + 1;
      while (e < ART_W && g.a[y * ART_W + e] === v) e++;
      if (v) rects += `<rect x="${x}" y="${y}" width="${e - x}" height="1" fill="${ART_C[v]}"/>`;
      x = e;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ART_W} ${ART_H}" width="${ART_W * 10}" height="${ART_H * 10}" shape-rendering="crispEdges">${rects}</svg>`;
  memo.set(id, svg);
  return svg;
}

/** The scene as a data URI, for <img> in satori. */
export function artDataUri(id: string): string {
  return "data:image/svg+xml;base64," + btoa(artSvg(id));
}
