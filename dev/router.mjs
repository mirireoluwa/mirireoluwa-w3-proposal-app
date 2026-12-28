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
  out.on("error", () => res.writeHead(502).end());
  req.pipe(out);
}).listen(54321, "127.0.0.1");
