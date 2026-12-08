// The stand-in GitHub of the end-to-end tests, over HTTP: the application is
// pointed at it with GITHUB_API_URL / GITHUB_WEB_URL (honoured only when the
// app is not hosted). Tests drive it through POST /__control.
import { createServer } from "node:http";
import { FakeGitHub } from "../../support/fake-github.mjs";

const port = Number(process.env.E2E_GITHUB_PORT ?? 54330);
const fake = new FakeGitHub({
  clientId: process.env.GITHUB_APP_CLIENT_ID,
  clientSecret: process.env.GITHUB_APP_CLIENT_SECRET,
  slug: process.env.GITHUB_APP_SLUG,
  publicKey: process.env.E2E_GITHUB_PUBLIC_KEY,
});
fake.webUrl = `http://127.0.0.1:${port}`;

const CONTROL = new Set(["addAccount", "addRepo", "mergePull", "setSecret", "uninstall", "finishRun", "latestRun", "actionsPush", "pulls", "closePull", "pullClosedPayload", "setChecks", "setPullState"]);

async function control(request) {
  const { method, args = [] } = await request.json();
  if (!CONTROL.has(method)) return Response.json({ error: "unknown method" }, { status: 400 });
  try {
    const result = fake[method](...args);
    // Sets and Maps do not travel as JSON; the tests only need plain fields.
    return Response.json({ result: JSON.parse(JSON.stringify(result ?? null, (_, value) => (value instanceof Set || value instanceof Map ? undefined : value))) });
  } catch (error) {
    return Response.json({ error: String(error?.message ?? error) }, { status: 400 });
  }
}

createServer(async (incoming, outgoing) => {
  const chunks = [];
  for await (const chunk of incoming) chunks.push(chunk);
  const url = `http://${incoming.headers.host}${incoming.url}`;
  const request = new Request(url, {
    method: incoming.method,
    headers: Object.entries(incoming.headers).flatMap(([key, value]) => (typeof value === "string" ? [[key, value]] : [])),
    body: incoming.method === "GET" || incoming.method === "HEAD" ? undefined : Buffer.concat(chunks),
  });
  let response;
  try {
    if (incoming.url === "/__health") response = new Response("ok");
    else if (incoming.url === "/__control" && incoming.method === "POST") response = await control(request);
    else response = await fake.handle(request);
  } catch (error) {
    response = Response.json({ error: String(error?.message ?? error) }, { status: 500 });
  }
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, "127.0.0.1", () => console.log(`[e2e-github] listening on 127.0.0.1:${port}`));
