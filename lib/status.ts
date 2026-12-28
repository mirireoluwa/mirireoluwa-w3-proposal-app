export const STATUS = {
  draft: { label: "Draft", tone: "plain" },
  in_review: { label: "In review", tone: "lavender" },
  changes_requested: { label: "Changes requested", tone: "yellow" },
  approved: { label: "Approved", tone: "mint" },
  sending: { label: "Sending", tone: "mint" },
  sent: { label: "Sent", tone: "green" },
  send_failed: { label: "Send failed", tone: "coral" },
  send_unconfirmed: { label: "Send not confirmed", tone: "orange" },
} as const;

export type Status = keyof typeof STATUS;
