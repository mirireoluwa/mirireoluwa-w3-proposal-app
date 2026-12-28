import { STATUS, type Status } from "@/lib/status";

export function StatusLabel({ status }: { status: Status }) {
  return <span className="status" data-tone={STATUS[status].tone}>{STATUS[status].label}</span>;
}
