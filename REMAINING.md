# Remaining

Everything not done, and whether that is a constraint or a choice.

| Item | Why it is not done | Kind |
|---|---|---|
| Server-authoritative waves and score verification | One pilot currently hosts shared waves. The relay checks reported scores for plausibility. | Choice |
| Accounts and sync | XP, achievements and unlocks stay in this browser | Choice |
| Free-text chat | Moderation; six preset emotes cover coordination | Choice |
| Several relay instances | Rooms are in one process's memory; scaling needs a shared pub/sub (for example Redis) | Constraint (free hosting) |
| Relay awake 24/7 | Would use ~730–744 of the workspace's 750 free Render hours a month and starve other free services | Constraint (free hosting) |
| Load testing with many players | No test harness for it yet | Not started |
| Low-end phone performance pass | Touch viewport tested on a Mac. Physical devices remain unmeasured | Not started |
| Private repositories | Needs OAuth and server-side tokens | Choice |
| Tests for trending-page markup changes | The scraper fails visibly, but the failure is not rehearsed | Not started |
