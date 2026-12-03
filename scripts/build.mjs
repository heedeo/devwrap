// Bundle the CLI into one file with zero runtime dependencies.
// The story page template is inlined as a string, with Geist fonts as base64,
// so the generated recap page never touches the network.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { readFileSync, chmodSync } from "node:fs";

const root = fileURLToPath(new URL("..", import.meta.url));
const b64 = (p) => readFileSync(root + p).toString("base64");
const pkg = JSON.parse(readFileSync(root + "package.json", "utf8"));

const inlinePage = {
  name: "inline-page",
  setup(b) {
    b.onLoad({ filter: /template\.html$/ }, (args) => {
      const html = readFileSync(args.path, "utf8")
        .replaceAll("__GEIST_WOFF2__", b64("assets/Geist-Variable.woff2"))
        .replaceAll("__GEIST_PIXEL_WOFF2__", b64("assets/GeistPixel-Square.woff2"));
      return { contents: html, loader: "text" };
    });
  },
};

await build({
  entryPoints: [root + "src/cli.ts"],
  outfile: root + "dist/cli.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  minify: false,
  legalComments: "inline",
  banner: { js: "#!/usr/bin/env node" },
  define: { __VERSION__: JSON.stringify(pkg.version) },
  plugins: [inlinePage],
  logLevel: "warning",
});
chmodSync(root + "dist/cli.mjs", 0o755);
console.log("built dist/cli.mjs");
