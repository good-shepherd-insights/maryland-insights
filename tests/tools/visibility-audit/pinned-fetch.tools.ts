// pinnedFetch() against a real local server. The loopback address is private, so isPrivate is
// mocked to let it through here; the lookup and response plumbing are what is under test.
import { createServer, type Server } from "node:http";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/lib/serverFacts", () => ({ isPrivate: (ip: string) => ip === "10.9.9.9" }));

let server: Server;
let port = 0;
const seenHosts: string[] = [];
beforeAll(async () => {
  server = createServer((req, res) => {
    seenHosts.push(String(req.headers.host));
    if (req.url === "/redirect") return res.writeHead(301, { location: "/sitemap.xml" }).end();
    if (req.url === "/gz") return res.writeHead(200, { "content-type": "application/gzip" }).end(gzipSync("<urlset><url><loc>https://a.com/x/</loc></url></urlset>"));
    if (req.url === "/empty") return res.writeHead(204).end();
    res.writeHead(200, { "content-type": "application/xml", "x-two": ["a", "b"] }).end("<urlset></urlset>");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  port = (server.address() as { port: number }).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("pinnedFetch", () => {
  it("connects to the address its own lookup vetted, and returns a normal Response", async () => {
    const { pinnedFetch } = await import("../../../src/lib/tools/sitepages-read");
    const f = pinnedFetch(async () => [{ address: "127.0.0.1", family: 4 }]);
    const res = await f(`http://site.example:${port}/sitemap.xml`, { headers: { "User-Agent": "t" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/xml");
    expect(res.headers.get("x-two")).toBe("a, b");
    expect(await res.text()).toBe("<urlset></urlset>");
    expect(seenHosts.at(-1)).toBe(`site.example:${port}`);
    const redirect = await f(`http://site.example:${port}/redirect`);
    expect([redirect.status, redirect.headers.get("location")]).toEqual([301, "/sitemap.xml"]);
    expect((await f(`http://site.example:${port}/empty`)).status).toBe(204);
    expect(new Uint8Array(await (await f(`http://site.example:${port}/gz`)).arrayBuffer()).slice(0, 2)).toEqual(new Uint8Array([0x1f, 0x8b]));
  });
  it("refuses to connect when the lookup answers with a blocked address", async () => {
    const { pinnedFetch } = await import("../../../src/lib/tools/sitepages-read");
    const f = pinnedFetch(async () => [{ address: "10.9.9.9", family: 4 }]);
    await expect(f(`http://site.example:${port}/sitemap.xml`)).rejects.toMatchObject({ code: "EBLOCKED" });
  });
  it("honours the abort signal", async () => {
    const { pinnedFetch } = await import("../../../src/lib/tools/sitepages-read");
    const f = pinnedFetch(async () => [{ address: "127.0.0.1", family: 4 }]);
    await expect(f(`http://site.example:${port}/sitemap.xml`, { signal: AbortSignal.abort() })).rejects.toThrow();
  });
});
