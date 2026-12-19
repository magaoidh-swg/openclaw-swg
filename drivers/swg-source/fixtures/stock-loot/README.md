# Stock tables for direct loot grants

These rows come from the SWG Source dsrc tree at
`f108591638feda500c682194fceb785f52fbc6ad`. Each key under `loot_types/`
or `loot_items/` is the file's path under
`sku.0/sys.server/compiled/game/datatables/loot/`. The extract keeps
the selected columns, required-item columns where present, and all their rows.

The `master_item.tab` entry comes from
`sku.0/sys.server/compiled/game/datatables/item/master_item/master_item.tab`.
The master item and component data extracts are from
`e91f0d9dce793e141dd7d31ad65dd67a7e05f9a0`. The master item extract keeps the
name, charges, value and scripts in their original columns for each reachable
static item. The component extract keeps the drop ranges for all three reachable
component templates.
