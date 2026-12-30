import Anthropic from "@anthropic-ai/sdk";
import { expect, it, vi } from "vitest";
import { explain } from "@/lib/claude";
vi.mock("server-only", () => ({}));

it("calls a request that ran out of time a timeout, whichever clock stopped it", () => {
  expect(explain(new Anthropic.APIConnectionTimeoutError()).code).toBe("timeout");
  expect(explain(new Anthropic.APIUserAbortError()).code).toBe("timeout");   // our own limit for both tries together
  expect(explain(new Anthropic.APIConnectionError({ message: "x" })).code).toBe("connection");
});
