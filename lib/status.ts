import type { IconName } from "@/components/icon";

/** The colour says whose turn it is: yellow the salesperson, lavender the approver, mint ready to send, green done, coral or orange a problem. */
export const STATUS = {
  draft: { label: "Draft", tone: "yellow", icon: "pencil" },
  in_review: { label: "In review", tone: "lavender", icon: "eye" },
  changes_requested: { label: "Changes requested", tone: "yellow", icon: "pencil" },
  approved: { label: "Approved", tone: "mint", icon: "done" },
  sending: { label: "Sending", tone: "mint", icon: "send" },
  sent: { label: "Sent", tone: "green", icon: "send" },
  send_failed: { label: "Send failed", tone: "coral", icon: "alert" },
  send_unconfirmed: { label: "Send not confirmed", tone: "orange", icon: "alert" },
} as const satisfies Record<string, { label: string; tone: string; icon: IconName }>;

export type Status = keyof typeof STATUS;

/** The coloured blocks at the top of the list. Every status belongs to exactly one. */
export const STAGES: { key: string; label: string; about: string; empty: string; tone: string; icon: IconName; statuses: Status[] }[] = [
  { key: "writing", label: "Being written", about: "The salesperson is on it", empty: "Nothing is being written right now.", tone: "yellow", icon: "pencil", statuses: ["draft", "changes_requested"] },
  { key: "review", label: "In review", about: "Waiting for a colleague", empty: "Nothing is waiting for a colleague to read.", tone: "lavender", icon: "eye", statuses: ["in_review"] },
  { key: "approved", label: "Approved", about: "Ready for the client", empty: "Nothing is approved and waiting to go out.", tone: "mint", icon: "done", statuses: ["approved", "sending"] },
  { key: "sent", label: "Sent", about: "With the client", empty: "Nothing has been sent to a client yet.", tone: "green", icon: "send", statuses: ["sent"] },
  { key: "problem", label: "Not delivered", about: "Needs a look", empty: "Every sent proposal was delivered.", tone: "coral", icon: "alert", statuses: ["send_failed", "send_unconfirmed"] },
];
