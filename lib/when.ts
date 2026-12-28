import { todayInLagos } from "./intake";

const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" });
export const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" });

/** "Today", "Yesterday" or the date, in Lagos. */
export function dayName(iso: string, now: Date) {
  const on = todayInLagos(new Date(iso));
  if (on === todayInLagos(now)) return "Today";
  if (on === todayInLagos(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return day.format(new Date(iso));
}
/** The same, with the time for the last two days. */
export function when(iso: string, now: Date) {
  const name = dayName(iso, now);
  return name === "Today" || name === "Yesterday" ? `${name}, ${time.format(new Date(iso))}` : name;
}
