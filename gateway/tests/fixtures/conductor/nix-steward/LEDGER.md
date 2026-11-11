# +nix-config ledger (conductor-nix-steward on hera)
Purpose: Keep every host's Nix configuration building and pinned
Goal: "Keep every host's Nix configuration building and pinned" (John, in this pane, 20261107T213000Z)

## Items
| slug | owner | what | writes | holds | state | first-seen | updated | waiting on | refs |
|---|---|---|---|---|---|---|---|---|---|
| nix-pin | nix-worker-1 | pin nixpkgs for every host | hera:~/src/nix-config/flake.lock | - | waiting-john | 22:05Z | 22:10Z | John, nix-4 | nix-config_20261107T220500.000000Z_from-nix-worker-1_9c8b7a6f |
| conductor-false-pages | nix | stop the scanner paging stale steward lines | hera:~/.local/share/agent-deck/conductor/director | - | active | 21:50Z | 22:30Z | - | nix-config_20261107T215000.000000Z_from-nix_5d4c3b2a |
## Questions
| q | from | protected | since | rung | default by | summary | refs |
|---|---|---|---|---|---|---|---|
| nix-4 | nix-worker-1 | no | 22:10Z | john | hold 17:00Z | pin nixpkgs to 24.11 | nix-config_20261107T221000.000000Z_from-nix-worker-1_a1b2c3d4 |
| nix-5 | pi | perhaps | 22:20Z | routed | - | seed the backlog | - |
## Workers
| name | host | harness | joined | last heard | class | items | nudges today |
|---|---|---|---|---|---|---|---|
| nix-worker-1 | hera | claude | 21:40Z | 22:10Z | waiting on John | nix-pin | 0 |
| nix | hera | claude | 21:40Z | 22:30Z | busy | conductor-false-pages | 0 |
| pi | hera | pi | 21:41Z | 22:20Z | starved | - | 0 |
## Watch
- 20261107T221000Z: nix-pin waits on John's answer to nix-4
