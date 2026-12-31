import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { patientFetch } from "@/lib/patient-fetch";

const reply = (status: number, message: string) => () => Promise.resolve(new Response(JSON.stringify({ code: "PGRST303", message }), { status }));
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, "warn").mockReturnValue(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function ask(...answers: (() => Promise<Response>)[]) {
  const fake = vi.fn();
  for (const a of answers) fake.mockImplementationOnce(a);
  vi.stubGlobal("fetch", fake);
  const result = patientFetch("http://db.test/rest/v1/proposals");
  await vi.runAllTimersAsync();
  return { status: (await result).status, calls: fake.mock.calls.length };
}
const future = reply(401, "JWT issued at future");

test("a session the database thinks is from the future is tried again", async () => {
  expect(await ask(future, reply(200, "ok"))).toEqual({ status: 200, calls: 2 });
});
test("it stops after three tries", async () => {
  expect(await ask(future, future, future)).toEqual({ status: 401, calls: 3 });
});
test("nothing else is repeated: not an expired session, and not a failed write", async () => {
  expect(await ask(reply(401, "JWT expired"))).toEqual({ status: 401, calls: 1 });
  expect(await ask(reply(500, "issued at future"))).toEqual({ status: 500, calls: 1 });
});
