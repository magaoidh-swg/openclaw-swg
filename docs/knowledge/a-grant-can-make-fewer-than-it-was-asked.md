# A grant can make fewer than it was asked

**The fact.** The bridge's grant of objects (`static_item`, `template`) makes them one at a time and stops at the
first that fails (a full inventory, a template the game cannot make). It still answers success when it made at
least one, and says how many: `granted <kind> <name> x<made> of <asked> (inventory full or create failed)`, with the
ids of what it made. A grant answers "failed" only when it made nothing.

Who may move an object is its template chain's `moveFlags`: `object/tangible/base/tangible_base.tpf` sets
`MF_player`, and many templates replace it with `MF_gm` (every terminal through `terminal/base/base_terminal.tpf`, and
plain crates such as `container/drum/large_plain_crate_s01.tpf`). `moveFlags = +[…]` adds to the base's flags,
`moveFlags = […]` replaces them. A datapad object (`object/intangible/…`, such as a vendor's control device) is made
by the system that owns it, which sets its owner and state (`library/vendor_lib.java`).

**How it was found.** Read, not tried: `script/gm/gm_bridge_player.java` `doGrant` (the loop over `count` that
breaks on an invalid id, and `return !objects.isEmpty()`); the `.tpf` files named above in `swgsource-dsrc`;
`script/library/static_item.java` for the no-trade tables (`datatables/no_trade/no_trade_shared.tab`,
`no_trade_removable.tab`) that make a static item `noTrade`.

**What it means for us.** A gift is recorded as what the game made, never as what was asked (`deliveryOf` in
`packages/core/fit.ts`), and a partial batch is never sent again whole. A template only staff can move is not given:
the player could not take it out of the inventory. `catalog kind=fit` reads both before anything is made
([design](../design/game-master.md#what-fits-a-use-and-a-place-557)).
