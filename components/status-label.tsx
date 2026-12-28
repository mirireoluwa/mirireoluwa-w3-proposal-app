import { STATUS, type Status } from "@/lib/status";

export function StatusLabel({ status }: { status: Status }) {
  const { tone, label } = STATUS[status];
  return <span className="status" data-tone={tone}>{label}</span>;
}
