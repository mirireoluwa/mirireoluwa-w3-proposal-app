/** The colour says whose turn it is: yellow the salesperson, lavender the approver, mint ready to send, green done, coral or orange a problem. */
export const STATUS = {
  draft: { label: "Draft", tone: "yellow" },
  in_review: { label: "In review", tone: "lavender" },
  changes_requested: { label: "Changes requested", tone: "yellow" },
  approved: { label: "Approved", tone: "mint" },
  sending: { label: "Sending", tone: "mint" },
  sent: { label: "Sent", tone: "green" },
  send_failed: { label: "Send failed", tone: "coral" },
  send_unconfirmed: { label: "Send not confirmed", tone: "orange" },
} as const;

export type Status = keyof typeof STATUS;

/** The coloured blocks at the top of the list. Every status belongs to exactly one. */
export const STAGES: { key: string; label: string; tone: string; statuses: Status[] }[] = [
  { key: "writing", label: "Being written", tone: "yellow", statuses: ["draft", "changes_requested"] },
  { key: "review", label: "In review", tone: "lavender", statuses: ["in_review"] },
  { key: "approved", label: "Approved", tone: "mint", statuses: ["approved", "sending"] },
  { key: "sent", label: "Sent", tone: "green", statuses: ["sent"] },
  { key: "problem", label: "Not delivered", tone: "coral", statuses: ["send_failed", "send_unconfirmed"] },
];
