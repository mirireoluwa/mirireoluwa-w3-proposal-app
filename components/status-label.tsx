import { OUTCOME, STATUS, type Outcome, type Status } from "@/lib/status";
import { Icon } from "./icon";

/** A badge: the stage in words and an icon, on a soft tint of its colour. Once the client answered, their answer. */
export function StatusLabel({ status, outcome }: { status: Status; outcome?: Outcome | null }) {
  const { tone, label, icon } = outcome ? OUTCOME[outcome] : STATUS[status];
  return <span className="badge" data-tone={tone}><Icon name={icon} />{label}</span>;
}
