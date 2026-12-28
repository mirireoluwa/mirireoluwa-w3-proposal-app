export const STATUS = {
  draft: { label: "Draft", tone: "neutral" },
  in_review: { label: "In review", tone: "blue" },
  changes_requested: { label: "Changes requested", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  sending: { label: "Sending", tone: "blue" },
  sent: { label: "Sent", tone: "neutral" },
  send_failed: { label: "Send failed", tone: "red" },
  send_unconfirmed: { label: "Send not confirmed", tone: "amber" },
} as const;

export type Status = keyof typeof STATUS;
