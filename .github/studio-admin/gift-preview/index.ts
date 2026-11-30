import { giftPreview } from "./product.mjs";

const origin = "https://admin.cachiappsstudio.fr";
const supabase = Deno.env.get("SUPABASE_URL");
const publicKey = Deno.env.get("SUPABASE_ANON_KEY");
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers });
}

function claims(token: string) {
  try {
    const payload = token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    return JSON.parse(atob(payload));
  } catch {
    return null;
  }
}

async function hasAccess(authorization: string) {
  const token = authorization.match(/^Bearer ([\w.-]+)$/i)?.[1];
  if (!token || !supabase || !publicKey) return false;
  const identity = claims(token);
  if (!identity?.sub || identity.aal !== "aal2") return false;
  const request = { headers: { authorization, apikey: publicKey }, signal: AbortSignal.timeout(5000) };
  const userResponse = await fetch(supabase + "/auth/v1/user", request);
  if (!userResponse.ok || (await userResponse.json()).id !== identity.sub) return false;
  const memberResponse = await fetch(supabase + "/rest/v1/studio_gift_admins?select=user_id&limit=1", request);
  return memberResponse.ok && (await memberResponse.json())[0]?.user_id === identity.sub;
}

Deno.serve(async request => {
  const caller = request.headers.get("origin");
  if (caller && caller !== origin) return reply({ status: "forbidden" }, 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply({ status: "invalid" }, 405);

  try {
    if (!(await hasAccess(request.headers.get("authorization") ?? ""))) {
      return reply({ status: "forbidden" }, 403);
    }
  } catch {
    return reply({ status: "unavailable" }, 503);
  }

  try {
    const { url } = await request.json();
    if (typeof url !== "string" || url.length > 2000) return reply({ status: "unsupported" });
    return reply(await giftPreview(url));
  } catch {
    return reply({ status: "unavailable" });
  }
});
