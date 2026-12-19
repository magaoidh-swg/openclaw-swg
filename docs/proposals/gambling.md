# Can one casino machine announce a payout?

**Do not build the payout announcement (#560).** A dealer can already greet visitors and
explain the tables. Keep those scenes. A standard slot machine gets a useful message after
a successful payment, but it carries no round number. A delayed copy could make the dealer
cheer for the wrong game. We cannot show that one payment earns exactly one reaction or
that attaching and removing a listener leaves play unchanged.

This records the drop decision in [the gambling issue](https://github.com/magaoidh-swg/swg-gamemaster/issues/560).
Bridge 10 has no machine listener or verb to install one. No listener was attached and
no transfers were run. Balance, timing, delivery and detachment are **unverified in game**.
Paths follow the [study's notation and C++ revision](game-systems-and-hooks.md#how-to-check-the-findings)
with [SWG Source scripts at 9bcdfaa9](https://github.com/magaoidh-swg/swgsource-dsrc/tree/9bcdfaa9eff321d2def62302c074a556b1bd8d4a/sku.0/sys.server/compiled/game).

## Follow one standard slot machine

`O/tangible/gambling/slot/standard.tpf:7` attaches `gambling.slot.standard`. Its
`OnInitialize` selects `slot_standard` unless overridden and calls the base script
(`S/gambling/slot/standard.java:6–21`). `D/gambling/slot/slot_standard.tab:1–4` supplies
reel symbols, weights, matching patterns and payouts. Verify both template and active
game type before considering a particular machine.

The machine keeps table type, limits, players, current player and turn stamp in object
variables that can persist. Initialization clears the player list and game state.
Reel weights, the open betting flag and window IDs live in temporary script variables
(`S/library/gambling.java:16–38,62–90`, `S/gambling/base/slot.java:14–29,398–446`).
The machine's bank and the named slot account belong to the game's money system.

`handlePlayerAdded` opens play. `handleSlotUi` can request payment. `handleBetPlaced`
checks the turn. `handleReelsSpinning` eventually schedules `handleParseResults`, which
moves the machine balance to the named account and evaluates the schedule
(`slot.java:30–44,65–113,169–211,232–325,454–474`).

```mermaid
sequenceDiagram
    participant M as Slot machine
    participant B as Game bank
    participant P as Player
    M->>M: handleParseResults
    alt No payout
        M->>P: Loss message
        M->>M: Schedule restart in three seconds
    else Positive schedule result
        M->>B: Request transfer from named account
        alt Transfer succeeds
            B-->>M: handleGamblingPayout
            M->>P: Payout message
            M->>M: Show winner text and schedule restart in three seconds
        else Transfer fails at the bank
            B-->>M: noHandler
        end
    end
```

The “won” log records the bet before settlement. The transfer request carries only
`player` and `payout` in its dictionary (`slot.java:324–340`).
`J/ScriptMethodsMoney.cpp:390–434` takes the reply address from the calling script's
owner, packs the dictionary and requests the transfer on the beneficiary. Invalid input
can return false before dispatch. The authoritative object chooses the success or failure
message from the transfer result, forwarding the request if necessary
(`G/object/ServerObject.cpp:6343–6362`). The reply goes to the **machine**.

`slot.java:342–360` checks the dictionary and player ID, sends the prose, logs the
receipt, shows the winner text and queues `handleDelayedRestart`. There is no matching
restart in the failed transfer branch here. A listener must never try to fix that.
Even a real payout says nothing about net profit.

Roulette is a separate case. `O/tangible/gambling/wheel/roulette.tpf:7` uses
`S/gambling/wheel/roulette.java:191–249`, which sums bets per player, requests a transfer
for each positive total and schedules restart after ten seconds outside the loop.
`S/gambling/base/wheel.java:200–216` shows the result per recipient. One spin could
produce several callbacks. Exclude wheels from a one-machine slot experiment.

## What a story can safely use

**Bridge 10 today.** The [service protocol](../design/gm-bridge-protocol.md) describes
bridge 9 at the revision studied. Check `hello` for actual verbs. In the game,
`S/gm/gm_bridge.java:59–67` and `S/gm/gm_bridge_player.java:197–208,319–327,625–671`
offer up to eight expiring interests per player for tasks, groups and collections.
A group interest could welcome a party to casino night. A host placed with `scene`
could use `actor do=react` on approach or `actor do=say` to answer a question about
the house rules. Neither implies a bet. The normal interest event names a player.
Do not reuse its envelope for an anonymous reaction.

**Smallest possible experiment.** Another player trigger cannot hear this direct
message. `listenToMessage` requires a broadcast. The [dispatch trace](game-systems-and-hooks.md#dispatch-and-its-limits)
shows why a second script on the same machine could hear it and why an override could
break the stock handler. A future bridge would need a negotiated, restricted verb to
arm or clear one approved machine by object ID for one short scene. Never accept a
script name from an agent. Pin the template, game type and location, refuse a second
owner and record the ordered script list before attaching a dedicated observer
(`S/base_class.java:2726–2741,2770–2774`).

Only observe `handleGamblingPayout`. Validate the stock fields locally, leave the
dictionary intact, contain errors and always return `SCRIPT_CONTINUE`. Never invoke
the stock handler. With a live lease, consume a temporary one-use scene key before
queueing a fixed anonymous cue. The service could accept that key once and have a
dealer say “The house pays out!” Send no player, stake, amount, balance or raw log
to the service, its audit records or a model. Drop stale or uncertain cues.

**Why stop here.** That key limits a scene to one cheer. It cannot distinguish a
delayed success from the previous scene, a repeated message or two identical genuine
payouts. Reading the current turn after delivery can identify a different turn.
Polling balances, scraping private logs, watching bets and forcing `alwaysWinner`
all compromise either privacy or the experiment. A stronger design would edit
`S/gambling/base/slot.java:329–332,353–358` in two places, roughly five to ten lines
plus a helper, to bind a unique pending round token to the transfer and consume it on
success after the stock restart is queued. That adds state to the money path just for
an announcement. Reject the edit and leave the machine alone.

## What would have to be proved to reconsider

Run paired tests on a test stack with the listener absent and present. Use a disposable
standard machine and a test character. Compare money changes **inside the game**.
Report only equality, callback counts and timing differences. A fabricated success
message cannot prove a transfer. No client, engine or database change is warranted.

| Test | Required result |
|---|---|
| Losing round | No cue. The same stake settles and the same three-second restart is scheduled. |
| Rejected request and failed bank transfer | Neither produces a cue. Account changes and restart behaviour match each corresponding control, including any missing restart. |
| Successful transfer | One anonymous reaction, the same bank changes, one stock notification sequence and the same restart delay. |
| Replay, late delivery across rearming, unrelated machine | No extra reaction. A genuinely new success must still be distinguishable. |
| Stop, expiry, restart and explicit removal | Stop accepting cues, clear only the observer's temporary state and detach only its own script after dispatch. Compare the full ordered list with the original after reload and play another normal round. |

At 500 players one armed machine needs one local check per success and at most one
queued cue per scene. Avoid a watcher per visitor. Compare tick latency and restart
timing under load with a slow or absent reader. Drop a cue on overflow. If the service
dies, the game must expire the lease and detach locally, including on load after a
restart. Keep cleanup available until the original script list is verified. The
recommended option installs nothing.

Stock stakes and payouts remain entirely in the game. Give no consolation prize,
arc credit, XP or item. A separate approved story gift would go through `grant`
and the [level and budget checks](../design/game-master.md#budgets) for character
day, agent day and arc. Credits count at face value, items at 1,000 each and ten XP
at one credit. Keep the grant record even with caps off. An anonymous cue can never
identify a recipient. There is no proposed gambling implementation issue.
