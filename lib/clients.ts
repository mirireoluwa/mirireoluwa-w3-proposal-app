/**
 * Finds another client's name where it shouldn't be, such as text carried over from an old proposal.
 * It knows the clients already in the app, and names that a document's own heading gives away.
 */
const HEADING = /^[ \t]*(?:proposal (?:for|to)|prepared for|client(?: name)?[ \t]*:|company(?: name)?[ \t]*:)[ \t]*:?[ \t]*([^\n]{3,80})$/gim;
const plain = (name: string) => name.toLowerCase().replace(/\b(?:ltd|limited|plc|inc|llc)\b\.?/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole words and the same capitals, so a client called "Harvest" isn't found in "harvest season". */
export const mentions = (text: string, name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, "u").test(text);

export const namesInHeadings = (text: string) => [...text.matchAll(HEADING)].map((m) => m[1].trim().replace(/[.,;:]+$/, "")).filter((name) => /^[\p{Lu}\p{N}]/u.test(name));

/** The names worth looking for: not this client under another spelling, and nothing too short to mean anything. */
export function otherClients(names: string[], own: string[]): string[] {
  const mine = own.map(plain).filter(Boolean);
  return [...new Set(names.map((n) => n.trim()))].filter((name) => {
    const n = plain(name);
    return n.length >= 4 && !mine.some((m) => m.includes(n) || n.includes(m));
  });
}
