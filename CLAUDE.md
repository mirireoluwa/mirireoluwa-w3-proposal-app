<!-- design-rules:start -->
## Frontend design rules

Applies to every task that creates or changes UI, without being asked.

1. Read `DESIGN.md` first. If the `ui-design-principles` skill is available, use it.
2. Use only the design tokens for spacing, radius, type, colour and component size.
3. Afterwards run `node scripts/design/check-tokens.mjs <source folder>` and `node scripts/design/inspect.mjs <page url>`.
4. Open the screenshots in `.design-review/`, check alignment, whitespace, hierarchy and mobile, fix what is wrong and run again.
<!-- design-rules:end -->
