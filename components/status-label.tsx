import { STATUS, type Status } from "@/lib/status";
import { Icon } from "./icon";

export function StatusLabel({ status }: { status: Status }) {
  const { tone, label, icon } = STATUS[status];
  return <span className="status" data-tone={tone}><Icon name={icon} />{label}</span>;
}
