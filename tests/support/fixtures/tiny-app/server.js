// A very small "customer application" for tests. It deliberately does two
// careless things a real application might do: it prints a secret at start,
// and it shows the names of every environment variable it received.
const fs = require("node:fs");
const http = require("node:http");

if (process.env.APP_MODE === "crash") {
  console.error("Cannot start: APP_MODE is crash.");
  process.exit(1);
}
console.log(`Starting with token ${process.env.API_TOKEN}`);

http
  .createServer((request, response) => {
    if (request.url === "/api/health") {
      response.writeHead(200, { "content-type": "text/plain" });
      return response.end("ok");
    }
    if (request.url === "/env") {
      response.writeHead(200, { "content-type": "application/json" });
      return response.end(
        JSON.stringify({
          names: Object.keys(process.env).sort(),
          mode: process.env.APP_MODE ?? null,
          seeded: fs.existsSync("seeded.txt"),
          cookie: request.headers.cookie ?? null,
          secretLength: (process.env.SESSION_SECRET ?? "").length,
          publicUrl: process.env.PUBLIC_URL ?? null,
        }),
      );
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<!doctype html><title>Tiny app</title><h1>Tiny app is running</h1>");
  })
  .listen(Number(process.env.PORT), "0.0.0.0");
