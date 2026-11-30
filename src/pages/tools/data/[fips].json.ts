import type { APIRoute, GetStaticPaths } from "astro";
import { countyFips, countyPayload } from "@/lib/tools/county";

// One small file per county, written at build. Tool scripts fetch only the county a visitor picks.
export const prerender = true;

export const getStaticPaths = (() => countyFips().map((fips) => ({ params: { fips } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ params }) =>
  new Response(JSON.stringify(countyPayload(String(params.fips))), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
