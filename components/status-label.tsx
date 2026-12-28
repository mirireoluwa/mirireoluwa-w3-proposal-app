import { STATUS, type Status } from "@/lib/status";
import { Icon } from "./icon";

/** A badge: the stage in words and an icon, on a soft tint of its colour. */
export function StatusLabel({ status }: { status: Status }) {
  const { tone, label, icon } = STATUS[status];
  return <span className="badge" data-tone={tone}><Icon name={icon} />{label}</span>;
}
