# Model choice: Claude Sonnet 5.6

Tested on 29 December 2026 on the live app. Both models got the same notes and the same prompt (v3): one draft for each of three clients, then one rewritten section.

| | Sonnet 5.6 | Haiku 5.5 |
| --- | --- | --- |
| Invented facts | 0 | 0 |
| Real gaps marked | All | All |
| Needless gaps, which block review | 0 in 3 drafts | 3, one in every draft |
| Time per draft | 5 to 8 seconds | 7 to 10 seconds |
| Average cost per draft | $0.0135 | $0.0011 |

**Where Haiku fell short**
- BrightPath: asked what the client will have after 6 weeks, although the deliverables answer it.
- Kora: said nothing else is in scope, then asked what else is in scope. It also told the client "no goals were given on the call".
- Medwell: asked the client which part to build first. That recommendation is what the client pays for.

**Where Sonnet fell short**
- Wrote one date as 2026-12-21. Haiku wrote every date properly.
- Repeated two points from another section in a rewrite.
- Both models asked Medwell about our own price. Prompt v4 addresses all three. One Sonnet draft of Medwell on v4 no longer asks about our price (test 58).

**Why Sonnet:** it costs about 1.2 cents more per draft, or about $1.25 for 100 drafts. Every needless gap stops a salesperson until they fix it by hand, which costs far more than a cent. Sonnet was also faster in all three cases.

**When Haiku would win:** thousands of short, simple drafts a day, with nobody waiting on them.

**How sure this is:** three drafts per model is a small sample. An earlier round with prompt v2 (one draft each) pointed the same way, with two needless gaps from Haiku and none from Sonnet. Changing the model takes one setting, `CLAUDE_MODEL`, so the choice can be tested again at any time.
