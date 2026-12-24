import { waitUntil } from "@vercel/functions";
import { captureServerError } from "../../lib/analytics/server";
import { DeliveryError, readDelivery, shapeOf, signed } from "../../lib/aiSeoCrew/delivery";
import { save } from "../../lib/aiSeoCrew/save";
import { services } from "../../lib/aiSeoCrew/services";
import { json } from "../../lib/siteReader";

export const prerender = false;

/**
 * AI SEO Crew's webhook: each signed article becomes a blog post draft with its SEO record.
 * Nothing here publishes a post. See docs/AI-SEO-CREW.md.
 */
export async function POST({ request }: { request: Request }): Promise<Response> {
  const { AI_SEO_CREW_SECRET: secret, SANITY_WRITE_TOKEN: token, KEENABLE_API_KEY: searchKey } = process.env;
  if (!secret || !token || !searchKey) return json(503, { error: "This address is not set up yet." });
  const raw = new Uint8Array(await request.arrayBuffer());
  if (!signed(raw, request.headers.get("x-crew-signature"), secret)) return json(401, { error: "The signature does not match." });

  try {
    let payload: any;
    try { payload = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new DeliveryError("The body is not JSON."); }
    console.info(`[ai-seo-crew] received ${shapeOf(payload)}`);
    const { finish, ...answer } = await save(services(token, searchKey), readDelivery(payload));
    // Filling the gaps takes longer than a sender may wait, so it runs after the answer.
    if (finish) waitUntil(finish());
    return json(200, answer);
  } catch (error) {
    captureServerError(error, { route: "/api/ai-seo-crew" });
    if (error instanceof DeliveryError) return json(422, { error: error.message });
    console.error(`[ai-seo-crew] ${(error as Error)?.message}`);
    return json(502, { error: "The article could not be saved. Send it again." });
  }
}
