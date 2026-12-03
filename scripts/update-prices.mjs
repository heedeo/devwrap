// Snapshot model prices from LiteLLM into src/prices.json.
// The CLI never fetches prices at run time. It uses this pinned file.
// Run: npm run prices
import { writeFileSync } from "node:fs";

const SRC = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
const KEEP = new Set(["anthropic", "openai", "gemini", "deepseek", "xai", "mistral"]);

const res = await fetch(SRC);
if (!res.ok) throw new Error(`LiteLLM fetch failed: ${res.status}`);
const all = await res.json();
const out = {};
for (const [key, v] of Object.entries(all)) {
  if (key.includes("/") || !v || typeof v !== "object") continue;
  if (!KEEP.has(v.litellm_provider)) continue;
  if (v.mode && v.mode !== "chat" && v.mode !== "responses") continue;
  if (typeof v.input_cost_per_token !== "number" || typeof v.output_cost_per_token !== "number") continue;
  const row = [v.input_cost_per_token, v.output_cost_per_token];
  row.push(typeof v.cache_read_input_token_cost === "number" ? v.cache_read_input_token_cost : null);
  row.push(typeof v.cache_creation_input_token_cost === "number" ? v.cache_creation_input_token_cost : null);
  out[key] = row;
}
const file = {
  source: SRC,
  fetchedAt: new Date().toISOString().slice(0, 10),
  columns: ["input", "output", "cacheRead", "cacheWrite"],
  unit: "USD per token",
  models: Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b))),
};
writeFileSync(new URL("../src/prices.json", import.meta.url), JSON.stringify(file, null, 0) + "\n");
console.log(`wrote ${Object.keys(out).length} models`);
