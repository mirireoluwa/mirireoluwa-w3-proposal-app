import { describe, expect, it } from "vitest";
import { thinEvidence } from "@/lib/evidence";

const check = (text: string, ...sources: string[]) => thinEvidence(text, sources).map((t) => `${t.text} | ${t.sample}`);

describe("results that sound stronger than their evidence", () => {
  it.each([
    ["two projects, not mentioned", "Our clients respond 90% faster.", "In two projects, replies were 90% faster.", ["90% | two projects"]],
    ["the sample is in the next sentence", "This cut delays by 40%.", "The pilot cut delays by 40%. That is based on 3 depots.", ["40% | 3 depots"]],
    ["3 of 4", "On-time delivery improved 75%.", "On-time delivery improved 75% for 3 of 4 customers.", ["75% | 3 of 4"]],
    ["one client", "Costs dropped 30%.", "Costs dropped 30% at a single client.", ["30% | a single client"]],
    ["n = 2", "Accuracy was 98%.", "Accuracy was 98% (n = 2).", ["98% | n = 2"]],
    ["times faster, in words and digits", "Work is three times faster.", "It was 3x faster in one pilot.", ["three times | one pilot"]],
    ["halved", "Waiting times are halved.", "Waiting times halved at 2 clinics.", ["halved | 2 clinics"]],
    ["no sample given", "Replies were 90% faster.", "Replies were 90% faster.", ["90% | null"]],
  ])("flags: %s", (_, text, source, expected) => expect(check(text, source)).toEqual(expected));

  it.each([
    ["the proposal says how small it was", "In two projects, replies were 90% faster.", "In two projects, replies were 90% faster."],
    ["digits in one, words in the other", "Across 2 projects, replies were 90% faster.", "In two projects, replies were 90% faster."],
    ["enough evidence", "Replies were 90% faster.", "Across 40 projects, replies were 90% faster."],
    ["a goal, not a result", "We will help you cut delays by 30%.", "They want to cut delays by 30% at two depots."],
    ["a payment term", "50% is due at the start.", "50% upfront for both projects."],
    ["a figure nobody gave, which another check catches", "This cuts delays by 40%.", "Nothing here."],
    ["no figures", "Your team will answer faster.", "Two depots answer slowly."],
  ])("accepts: %s", (_, text, source) => expect(check(text, source)).toEqual([]));

  it("goes by the best source when two give the same figure", () =>
    expect(check("Replies were 90% faster.", "In two projects, replies were 90% faster.", "A study of 120 companies found replies 90% faster.")).toEqual([]));
  it("stays quick on long material", () => {
    const start = Date.now();
    check("Replies were 90% faster. ".repeat(300), "one two three four 90% faster a b c d ".repeat(800));
    expect(Date.now() - start).toBeLessThan(1500);
  });
});
