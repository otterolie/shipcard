import http from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { audit } from "../src/index.js";

it("says how to raise Node's limit when a site sends too many response headers", async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html", "x-big": "a".repeat(33_000) });
    res.end("<title>Big</title>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await expect(audit(`http://127.0.0.1:${port}/`)).rejects.toThrow("NODE_OPTIONS=--max-http-header-size=65536");
  } finally {
    server.close();
  }
});
