// Local stand-in for Supabase's front door: /auth/v1 goes to Auth, /rest/v1 goes to the database API.
import http from "node:http";
const routes = { "/auth/v1": 9999, "/rest/v1": 3001 };
http.createServer((req, res) => {
  const prefix = Object.keys(routes).find((p) => req.url.startsWith(p));
  if (!prefix) return res.writeHead(404).end();
  const headers = { ...req.headers };
  // A publishable key is not a token. Without a signed-in user the request is anonymous.
  if (!headers.authorization?.startsWith("Bearer ey")) delete headers.authorization;
  const out = http.request({ host: "127.0.0.1", port: routes[prefix], method: req.method, path: req.url.slice(prefix.length) || "/", headers },
    (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  // A page that was left halfway cancels its requests. By then the answer may have started already.
  out.on("error", () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
  res.on("close", () => out.destroy());
  req.pipe(out);
}).listen(54321, "127.0.0.1");
