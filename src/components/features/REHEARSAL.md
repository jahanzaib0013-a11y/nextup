# Rehearsal: RoomDemo (NextUp hero)

Gold: `linear` for the wide-hero framing (one window, inset top and sides, off the bottom; real words only on the story rows) and `reorder` for the queue (rows placed by transform, gliding between slots). Changed: NextUp's tokens (tangerine accent, Figtree via `--font-sans`), a two-column room (player + Up next), play once instead of loop.
Beats: 1 room mid-video, 2 two friend reactions float up, 3 upvote "Acoustic sessions" (fill + 2→3 roll), 4 row glides to the top; payoff held 2.6s. Plays once (~9s); poster = payoff.
Captured: 1280 (wide) and 390 (compact: mini now-playing strip + queue), light theme, reduced motion via poster.
Gate: `rehearsal passed` at 1280 and 390 (Stageshow preview, `examples/nextup-room`).
Film:
- kit override ×6 → false positive in the Next host only: film recognizes kit CSS by a `/kit/` file path, Next bundles it under `/_next/static/`. Built CSS keeps every kit rule in `@layer stageshow`; room-demo.css never targets `.ss-*__*`. Passes in the preview.
- framing (compact window taller than wide) → compact redesigned around a mini player, stage 358×336.
- shadow sliced by stage edge → 48px gutter (hero shadow reach), compact uses `--ss-shadow-window`.
- lands on a transform / steps in its box → `will-change: transform` on slots, vote pill and `.nx-demo`.
- half-pixel glyph in the vote pill → symmetric 10px padding (not re-filmed).
Review: no separate fresh-eye review run.
Assumptions: Unsplash images already used by the site; no shared cursors (NextUp has none).
Unresolved: none blocking.
Not checked: dark theme (the site has none), the gate on the final padding tweak, the preview copy is a snapshot (re-copy before re-filming).
