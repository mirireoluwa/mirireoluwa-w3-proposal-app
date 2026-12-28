// Stands in for Gmail in local tests, so no real email can leave and every failure can be produced on demand.
// The recipient's name picks the behaviour. Each accepted email is added to /tmp/w3-mail.jsonl.
import { appendFileSync } from "node:fs";
import net from "node:net";

net.createServer((socket) => {
  let buffer = "", to = "", reading = false;
  const say = (line) => socket.writable && socket.write(`${line}\r\n`);
  socket.on("error", () => {});
  say("220 fake mail");
  socket.on("data", async (chunk) => {
    buffer += chunk;
    for (;;) {
      if (reading) {
        const end = buffer.indexOf("\r\n.\r\n");
        if (end < 0) return;
        const raw = buffer.slice(0, end);
        buffer = buffer.slice(end + 5);
        reading = false;
        if (to.startsWith("spam")) { say("550 5.7.1 Message refused as spam"); continue; }
        appendFileSync("/tmp/w3-mail.jsonl", `${JSON.stringify({ to, raw })}\n`);
        if (to.startsWith("dropped")) return socket.destroy();          // accepted, but the answer never arrives
        if (to.startsWith("slow")) await new Promise((done) => setTimeout(done, 3000));
        say("250 2.0.0 OK fake");
        continue;
      }
      const end = buffer.indexOf("\r\n");
      if (end < 0) return;
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const verb = line.slice(0, 4).toUpperCase();
      if (verb === "EHLO") { say("250-fake"); say("250 AUTH PLAIN"); }
      else if (verb === "AUTH") say("235 ok");
      else if (verb === "RCPT") {
        to = line.match(/<(.*?)>/)[1];
        say(to.startsWith("nobody") ? "550 5.1.1 No such user" : to.startsWith("busy") ? "451 4.3.0 Try later" : "250 ok");
      } else if (verb === "DATA") { reading = true; say("354 go"); }
      else if (verb === "QUIT") { say("221 bye"); socket.end(); }
      else say("250 ok");
    }
  });
}).listen(54340, "127.0.0.1");
