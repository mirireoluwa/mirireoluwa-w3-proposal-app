import type { Instrumentation } from "next";

/** Runs once when the server starts. The work sits in its own file, because it needs Node.js. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") (await import("./instrumentation-node")).started();
}

/** Every page, form or route that broke without handling it itself. */
export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (process.env.NEXT_RUNTIME === "nodejs") await (await import("./instrumentation-node")).broke(...args);
};
