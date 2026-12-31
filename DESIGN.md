# DESIGN.md

The design rules for this project. Read this before creating or changing any page. If code and this file disagree, fix the code or update this file on purpose. Never leave both.

## 1. Project

Fill in from the repo and the brief. Mark guesses "(assumed)".

- **Positioning:** Koya Talent's proposal desk. Known for never letting an unapproved or invented claim reach a client.
- **Users:** salespeople writing up a call on a laptop, approvers often on a phone (assumed).
- **Top task:** turn call notes into a proposal that is ready to approve.
- **Pages and modes:** sign-in, list, intake, review: all **work** pages, calm. The client's proposal page: **read**, quiet.
- **Direction:** the form tells you what is missing before Claude is asked to write anything.
- **Stack:** Next.js, plain CSS with tokens, no component library.
- **Token file:** app/tokens.css
- **Layout:** the same admin layout as the Week 2 operations dashboard. Black sidebar (260) that floats 12 from the edges with 8px corners, and a white block on the current page. Grey page. Top bar: small capitals line, light title, page button on the right, a row of views with a black block on the current one, then key facts. Under it, panels with one gap everywhere: white for information, a deck colour when it asks for something. On proposals the main panel is on the left and small panels follow you on the right. The floating bar is exactly as wide as the main panel.
- **Dashboard:** key numbers in one white panel split by hairlines, then what to act on (coloured, numbered), then the full table. The numbers are never separate coloured cards.
- **Buttons:** black for the main action, outlined for every other action, 6px corners. Hover fills them black. Nothing gets an underline on hover, and no action is written as an underlined link. Edit and Rewrite on each section are icons only (pencil, magic wand), with their name on hover and keyboard focus and a full name for screen readers. New proposal is always the page with a plus. While a section is being edited or rewritten, its Save or Rewrite and Cancel buttons sit under its box, with any error, and the floating bar steps aside. Deleting is the one red action: a red outline first, then solid red on the button that does it. Hand to a colleague and Delete sit at the right of a proposal's header (icons alone below 1280) and ask in a dialog, with the safe choice first and focused.
- **Colour means whose turn it is:** yellow the salesperson, lavender the approver, mint ready, green sent, coral or orange a problem. Status is a badge: an icon and words on a soft tint of that colour (components/status-label.tsx).
- **Account:** at the foot of the sidebar: a tile with the person's initial in their role's colour (salesperson yellow, approver lavender, admin mint), the role, then the email. Sign out is a row like the links above it. On small screens the tile sits in the black header and opens the same details in a black menu.
- **List rows:** hover shows a rounded block (8px) the shape of the row, clear of the lines above and below. Each company has a small tile with its initials.
- **Client page:** a black cover, then the proposal in a narrow centred column. No sidebar, and one button: Download PDF. The PDF follows the same layout (lib/pdf/render.tsx). At 1440 and up the inspection reports the side padding as off the scale. That is the centring, not a chosen space.
- **Few words:** a panel says its point in a title and short lines, not sentences. If the floating bar already says it, a panel doesn't repeat it.
- **Brand:** black, white and the Koya deck colours (mint, green, yellow, lavender, orange, coral). Space Grotesk for headings, client names and big numbers, Instrument Sans for everything people read or fill in (owner's choice, from truenorthplace.com), DM Mono for counts. Instrument Sans has no naira sign or Yoruba dotted letters, so those characters alone come from Public Sans. Same family as the Week 2 dashboard.

## 2. Base system

**Atlassian Design System**, for grid, spacing, type steps and corner radius. We take its structure, not its look: brand, colour and typeface are this project's own.

One base only. Do not bring in numbers from Material, Carbon, Fluent, Ant or Apple. If a component library is installed, theme it with these tokens.

_Project already committed to another system? Name it here, replace the values below with its values, and use only that._

## 3. Grid and breakpoints

| Range (px) | Tailwind | Columns | Gutter | Side margin |
|---|---|---|---|---|
| 320 to 479 | base | 2 | 12 | 16 |
| 480 to 767 | `sm` | 6 | 12 | 16 |
| 768 to 1023 | `md` | 6 | 12 | 16 |
| 1024 to 1439 | `lg` | 12 | 16 | 32 |
| 1440 to 1767 | `xl` | 12 | 16 | 32 |
| 1768 and up | `2xl` | 12 | 16 | 32 |

- Wide container 1296 for apps, dashboards and marketing. Narrow container 864 for articles and long forms. Both include the margins. Full width only for boards, maps and very wide tables.
- Page level blocks start and end on column lines. Spans on 12 columns: 12, 6, 4 or 3, or a centred 8 or 10.
- Buttons, icons and the insides of cards follow the spacing scale, not the grid.
- The grid covers the main area only, never the side nav.

## 4. Spacing

`0 2 4 6 8 12 16 20 24 32 40 48 64 80` px, as `--space-*`. Nothing between.

| Steps | Use for |
|---|---|
| 2 to 8 | Icon to text, inside badges and inputs, button groups |
| 12 to 24 | Button and card padding, items in a component |
| 32 to 80 | Between blocks and page sections |

- Space inside a group is always smaller than space around it. Aim for at least one clear step up, such as 8 inside and 24 outside.
- A heading sits closer to the text it introduces than to what came before.
- Matching items get matching gaps.
- The parent sets the gap (`gap`, stack). Components carry no outer margins.
- Use the layout roles in pages (`--layout-margin`, `--layout-gutter`, `--layout-section`, `--layout-card`). They change at breakpoints by themselves.

**Tailwind:** allowed steps are `0 0.5 1 1.5 2 3 4 5 6 8 10 12 16 20`. No `p-7`, no `mt-[13px]`.

## 5. Type

| Role | Size / line | Token |
|---|---|---|
| Hero, 1024 up | 56 / 64 | `display-large` |
| Hero, small screens | 40 / 48 | `display` |
| Marketing page title | 32 / 36 | `h1-large` |
| App page title | 28 / 32 | `h1` |
| Section | 24 / 28 | `h2` |
| Subsection, card, modal | 20 / 24 | `h3` |
| Small heading | 16 / 20 | `h4` |
| Body | 16 / 24 | `body` |
| Dense app UI, tables, labels | 14 / 20 | `compact` |
| Fine print | 12 / 16 | `fine` |

- One `h1` a page. Never skip a level. Pick the level by structure, then the matching style.
- Weights: 400, 500, 700. Two typefaces at most.
- Text lines stay under 65ch.

## 6. Shape and component size

- **Radius:** 2 badge, 4 tag, 6 button and input, 8 card and menu, 12 modal and large panel, 16 media, full avatar. Something nested never has a larger radius than its container.
- **Corner shape:** Apple's smooth corner everywhere (owner's rule for every project): `corner-shape: superellipse(1.34)` with the radius times 1.21, both set once in the token file, so a page only ever uses the radius tokens. Dots, counts and spinners are true circles and say `corner-shape: round`. Older browsers show plain corners at the sizes above, and so do emails.
- **Controls:** 48 high on touch and small screens, 40 on desktop, 32 only in dense desktop tools. Buttons and inputs on one row share a height.
- **Icons:** 16 beside text, 24 alone.
- **Borders:** 1 for lines, 2 for selected and focus.

## 7. Hierarchy and alignment

- One primary button per view. It is the only filled brand button.
- The most important thing sits at the top and the starting edge, with the most space around it.
- Use size, weight and space first, colour second, boxes last.
- Left align text. Centre only a short hero or an empty state. Right align numbers in tables.
- Shared edges match exactly. A 1 to 4px miss is a bug.
- In a row of cards, titles, bodies and actions line up across cards.

## 8. Small screens

- Design at 360 first. Nothing scrolls sideways at 320.
- At each width decide what to reveal, divide, resize, move or swap. Never drop a feature because the screen is small.
- Below 768: one pane, stacked columns, main action within thumb reach. Two panes from 1024.
- Tables become stacked rows, or scroll inside their own box with the first column fixed.
- Keep fixed bars clear of notches with `env(safe-area-inset-*)`.

## 9. Look

- Every choice comes from this subject and brand. If a competitor could use the page unchanged, it isn't done.
- Fix content first, then structure, then styling.
- No invented numbers, quotes, customers or logos. Use marked placeholders.
- No purple gradient heroes, gradient text, icon tiles on every card, rows of identical cards where a list is clearer, small labels above every heading, or emoji as icons.
- **Sell and show pages** have one bold move. **Work pages** open on the task and stay calm.
- Never put boxes, cards or pills behind single list items. A whole list can sit in one panel. Use space and hairlines.
- Deck colours mark state and panels that ask for something, and always sit beside words.

### Motion

- Everyday motion runs 100 to 400ms, moves only `transform`, `opacity` or `clip-path`, and never delays a click. Pieces live in `components/motion.tsx`, keyframes at the end of `app/app.css`.
- Panels, text and rows rise. Margin notes slide in from the right. Highlights sweep over the words they mark.
- Only what changed moves: a rewritten section, not the whole proposal.
- Two motion graphics: the sign-in illustration, whose pieces arrive in the order of the work (plays once), and the lines that fill in while Claude writes (stops when the text arrives).
- Every wait has words beside the movement. Page placeholders and link lines wait 150ms, so fast pages don't flicker.
- With reduced motion on, nothing moves and every state still reads correctly. A browser test checks the sign-in page.

## 10. Check before done

1. `node scripts/design/check-tokens.mjs src`
2. `node scripts/design/inspect.mjs http://localhost:3000/page`
3. Look at each screenshot: alignment, whitespace, hierarchy, mobile. For new pages, run step 2 again with `--big-text` and try long names, missing data, 0, 1 and 1,000 items.
4. Fix, then run again until no errors remain and the pictures look right.

## 11. Exceptions

Only if a token truly cannot do the job. Add a row here and put `design-ok: reason` in a comment on that line.

| Where | Value | Why |
|---|---|---|

## 12. Taste

Corrections from the owner that apply beyond one screen. One line each, with the reason.

| Applies to | Rule | Why |
|---|---|---|
| Lists | No boxes behind items | Owner's standing preference |
| All pages | Keep the black sidebar and Koya style | Owner tried a white minimalist version and came back to this |
| All pages | One floating black bar for actions, one mint button in it | Owner asked for the floating controls from the white version |
| All pages | Be bold with the deck colours and large light type | Owner found the plain white layout too weak |
| Sign-in | Black side with one flat illustration in the deck colours: the call, the notes, the proposal, the approval, the send (components/sign-in-art.tsx). No text in it, no colour bands. From 768 up; phones go straight to the form | Owner disliked the four stacked bands, then asked for a picture instead of the text example |
| Dashboard and buttons | Follow the Week 2 dashboard exactly | Owner disliked the four coloured count cards and the underlined actions |
| All pages | Fill the width, line up both edges | Owner found too much space on the right |
| All pages | Icons beside words, never alone, 16px | They help scanning; the words carry the meaning |
| All pages | Few words, clear type, hairlines | Owner asked for less clutter |
