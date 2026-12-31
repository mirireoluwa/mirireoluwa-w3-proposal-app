// Stands in for the Claude API in local tests, so they are free and every failure can be produced on demand.
// The company name in the notes picks the behaviour. Start: node dev/fake-claude.mjs
import http from "node:http";

// Reads "Label: value" lines, the way Claude would read a tidy document. The client's name again picks the behaviour.
const LABELS = { client_name: "Client", client_email: "Email", company_name: "Company", date_of_call: "Call date", salesperson_name: "Salesperson", client_needs_summary: "Needs",
  goals_and_objectives: "Goals", project_scope: "Scope", recommended_services: "Deliverables", proposed_timeline: "Timeline", estimated_pricing: "Price" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function readDocument(text) {
  const line = (label) => text.match(new RegExp(`${label}\\s*[:|]\\s*([^\\n]*)`))?.[1].replace(/[\s|]+$/, "") ?? "";
  const read = { several_clients: (text.match(/^Company:/gm) ?? []).length > 1 };
  for (const [key, label] of Object.entries(LABELS)) read[key] = { value: line(label), quote: line(label) };
  const [day, month, year] = read.date_of_call.value.split(" ");
  if (year) read.date_of_call.value = `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
  if (text.includes("Invents")) read.estimated_pricing = { value: "₦9,900,000", quote: read.estimated_pricing.quote || "Company" };
  return read;
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const ask = JSON.parse(body.messages[0].content);
  const n = ask.notes;
  const company = ask.document ?? n["Company name"];
  const send = (status, json) => { res.writeHead(status, { "content-type": "application/json", "request-id": "req_fake" }); res.end(JSON.stringify(json)); };
  const reply = (value, stop_reason = "end_turn") => send(200, {
    id: "msg_fake", type: "message", role: "assistant", model: body.model, stop_reason, stop_sequence: null,
    content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }], usage: { input_tokens: 1500, output_tokens: 900 },
  });

  await wait(company.includes("Slow") ? 4000 : 300);
  if (company.includes("Overloaded")) return send(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } });
  if (company.includes("Badkey")) return send(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
  if (company.includes("Refused")) return reply("", "refusal");
  if (company.includes("Cutoff")) return reply('{"introduction": "Thank', "max_tokens");
  if (company.includes("Badshape")) return reply({ hello: "world" });

  if (ask.document) return reply(readDocument(ask.document));

  const material = ask.material[0];
  const quote = material?.text.split("\n").find((line) => line.length > 20)?.slice(0, 120);
  if (ask.current_proposal) return reply({ text: `Rewritten: ${ask.salesperson_request}`, facts_from_material: [] });
  reply({
    introduction: `Thank you for speaking with us. ${n["Summary of client's needs"]}${company.includes("Invents") ? " This will cut delays by 40%." : ""}`,
    project_scope: n["Project scope"],
    recommended_approach: `We start with a short review of how ${company} works today.${quote ? ` ${quote}` : ""}`,
    deliverables: n["Recommended services or deliverables"].split("\n").map((d) => `- ${d}`).join("\n"),
    timeline: `We expect the work to take ${n["Proposed timeline"]}.`,
    pricing: company.includes("Invents") ? "The cost is ₦2,000,000." : `The estimated cost is ${n["Estimated pricing"]}.`,
    facts_from_material: quote ? [{ section: "recommended_approach", statement: quote, quote: company.includes("Misquotes") ? "Words that are nowhere in the file" : quote, source: material.name }] : [],
    questions_for_client: ["Who sends the updates today?"],
  });
}).listen(54330, "127.0.0.1", () => console.log("fake Claude on 54330"));
