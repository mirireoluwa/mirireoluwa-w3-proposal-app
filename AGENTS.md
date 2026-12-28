<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- design-rules:start -->
## Frontend design rules

Applies to every task that creates or changes UI, without being asked.

1. Read `DESIGN.md` first. If the `ui-design-principles` skill is available, use it.
2. Use only the design tokens for spacing, radius, type, colour and component size.
3. Afterwards run `node scripts/design/check-tokens.mjs <source folder>` and `node scripts/design/inspect.mjs <page url>`.
4. Open the screenshots in `.design-review/`, check alignment, whitespace, hierarchy and mobile, fix what is wrong and run again.
<!-- design-rules:end -->
