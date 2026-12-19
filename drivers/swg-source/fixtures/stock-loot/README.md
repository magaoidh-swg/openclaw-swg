# Stock tables for direct loot grants

These rows come from the SWG Source dsrc tree at
`f108591638feda500c682194fceb785f52fbc6ad`. Each key under `loot_types/`
or `loot_items/` is the file's path under
`sku.0/sys.server/compiled/game/datatables/loot/`. The extract keeps
the selected columns, required-item columns where present, and all their rows.

The `master_item.tab` entry comes from
`sku.0/sys.server/compiled/game/datatables/item/master_item/master_item.tab`.
It keeps the name and value cells in their original positions for each reachable
static item, including blank values that default to zero.
