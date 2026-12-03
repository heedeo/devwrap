// The Heedeo check when someone claims a handle. Claiming a handle is a sign-up,
// so it is sent as Heedeo's "signup" action with the handle as the user id.
// A republish by the handle's owner (with the delete token) is not checked again.
//
// Heedeo answers a band: allow, verify, review or block. This site maps it:
//   flagged, or band "block"          -> "block": refuse the publish
//   band "verify" or "review", or no
//   usable browser token              -> "challenge": ask for a second click
//   anything else                     -> "allow"
// When Heedeo does not answer (network error, timeout, bad key) the result is
// "allow": an outage never refuses anyone.
import { Heedeo } from "@heedeo/sdk";
import { heedeoOn, type Env } from "./env";

export type Check = "allow" | "challenge" | "block" | "off";

let warned = false;

export async function checkSignup(env: Env, request: Request, handle: string, token: string | null): Promise<Check> {
  if (!heedeoOn(env)) {
    if (!warned) {
      warned = true;
      console.log("heedeo check is off: HEEDEO_PUBLIC_KEY and HEEDEO_SECRET_KEY are not both set");
    }
    return "off";
  }
  const heedeo = new Heedeo({
    secretKey: env.HEEDEO_SECRET_KEY,
    ...(env.HEEDEO_API_URL ? { baseUrl: env.HEEDEO_API_URL } : {}),
  });
  const verdict = await heedeo.evaluate({ request, token, action: "signup", userId: handle });
  console.log("heedeo signup", JSON.stringify(verdict.toLog()));
  if (verdict.error || !verdict.data) return "allow";
  if (verdict.flagged || verdict.band === "block") return "block";
  if (verdict.noToken || verdict.band === "verify" || verdict.band === "review") return "challenge";
  return "allow";
}
