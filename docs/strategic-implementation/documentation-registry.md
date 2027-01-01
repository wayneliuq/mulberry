This registry tracks implementation-facing documentation used by strategic implementation workflows. Keep entries concise and current so downstream planning can reference authoritative docs without rediscovery.

| Path | Covers | Last Updated | Update Trigger | Owning Area |
| --- | --- | --- | --- | --- |
| `docs/game-type-basketball.md` | Basketball scoring model, seasons, dashboard behavior, OpenSkill replay, team presets, and reproducibility constraints. | 2026-06-25 | Any change to basketball round metadata, season boundaries, scoring logic, dashboard metrics, leaderboard filters, team presets, or historical replay rules. | basketball |
| `docs/nba-comp-design.md` | Design intent and algorithm details for pro-basketball comparison matching in basketball dashboards. | 2026-05-20 | Any change to comparison dimensions, matching assignment behavior, thresholds, pool composition, or dashboard comparison UX. | dashboards-basketball |
| `docs/rules.md` | Cross-game platform rules for historical integrity, settings snapshots, locking behavior, and settlement semantics. | 2026-05-20 | Any change to core historical invariants, lock/remove semantics, settlement behavior, or data reproducibility requirements. | core-rules |
| `docs/agent-cli.md` | Agent CLI (`npm run agent`): auth, reference syntax, every command, round arguments per game type, and parity maintenance. | 2026-11-30 | Any new or changed `admin-write` action, game type, round mode, or round metadata. | agent-cli |
| `docs/performance.md` | How pages and edits stay fast: saved queries, edits shown before the server confirms, the `leaderboard_stats` function, and edge function round trips. | 2027-01-01 | Any new write, any change to leaderboard math or saved query shapes. | core-performance |
