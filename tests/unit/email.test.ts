import { expect, it } from "vitest";
import { clientEmail, mayEmail } from "@/lib/email";

const facts = { client_name: "Ada <b>Obi</b>", company_name: "Bright\r\nBcc: thief@evil.example", salesperson_name: "Tunde" };

it("keeps names from adding headers or HTML", () => {
  const mail = clientEmail(facts, "https://app.example/p/abc");
  expect(mail.subject).toBe("Proposal for Bright Bcc: thief@evil.example");
  expect(mail.html).not.toContain("<b>Obi");
  expect(mail.html).toContain("&#60;b&#62;Obi");
  expect(mail.text).toContain("https://app.example/p/abc");
});
it("shows the preview's note without turning it into an address", () => {
  const mail = clientEmail(facts, "#", "Made when you send it");
  expect(mail.html).toContain("Made when you send it</a>");
  expect(mail.html.match(/href="[^"]*"/g)).toEqual(['href="#"', 'href="#"']);
});
it("signs without a gap when no salesperson is named", () => {
  const mail = clientEmail({ ...facts, salesperson_name: " " }, "x");
  expect(mail.text.endsWith("Best regards,\nKoya Talent")).toBe(true);
  expect(mail.fromName).toBe("Koya Talent");
});
it("only allows addresses on the list", () => {
  const list = "ada@x.example, Me@Gmail.com";
  expect(mayEmail("ADA@x.example ", list)).toBe(true);
  expect(mayEmail("me+client1@gmail.com", list)).toBe(true);
  expect(mayEmail("bob@x.example", list)).toBe(false);
  expect(mayEmail("ada@x.example.evil.example", list)).toBe(false);
  expect(mayEmail("bob@x.example", "")).toBe(false);
  expect(mayEmail("bob@x.example", "*")).toBe(true);
});
