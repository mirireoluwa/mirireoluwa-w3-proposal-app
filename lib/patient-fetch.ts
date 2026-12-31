import { log } from "./log";

const WAITS = [400, 1200];

/**
 * Supabase signs people in on one server and answers on another. If their clocks differ for a moment, the second refuses
 * a session that is seconds old, as "issued at future" (PGRST303). It refused before doing anything, so asking again is safe.
 */
export const patientFetch: typeof fetch = async (input, init) => {
  for (const wait of WAITS) {
    const answer = await fetch(input, init);
    if (answer.status !== 401 || !(await answer.clone().text()).includes("issued at future")) return answer;
    log.warn("database.clock_behind", { retry_in_ms: wait });
    await new Promise((done) => setTimeout(done, wait));
  }
  return fetch(input, init);
};
