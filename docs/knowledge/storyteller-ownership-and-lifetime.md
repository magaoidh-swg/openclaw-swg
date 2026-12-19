# Storyteller scenery and player-owned placement

**The fact.** A prop token names a tangible template. Deploying it adds a player owner, a
controller, an examine attribute with the owner's name and a destroy menu for the owner,
assistant or god player. Normal prop and NPC expiry is 16 hours. A player city adds eight
hours, and its Storyteller specialization can add another twelve. Outdoor placement checks
no-build and blocked regions, blocked planets and mission-city zoning. Indoor placement checks
token eligibility and building administration. God mode can bypass the placement checks.

**How it was found.** The torch mapping is in `datatables/item/master_item/storyteller_item.tab:8`.
`script/library/storyteller.java:218–261,326–373` creates the objects and assigns their owners,
`:44–45,544–670,1681–1717` sets the defaults, placement rules and bonuses, and
`script/systems/city/city_hall.java:533–542` checks the city specialization.
The prop controller handles initialization and expiry, the menu and examine
(`script/systems/storyteller/prop_controller.java:13–80,92–118,129–157`). Its initialization
handler resumes cleanup for a reinitialized object. Ordinary torch creation is nonpersistent
by source: `script/library/create.java:58–107` forwards tangible placement to `createObject`,
`src:engine/server/library/serverScript/src/shared/ScriptMethodsObjectCreate.cpp:373–402,630–675`
passes `persisted=false`, and
`src:engine/server/library/serverGame/src/shared/core/ServerWorld.cpp:740–750,1033–1039`
also honors the template's persistence flag. The torch inherits `persistByDefault=false` from
`object/object/base/base_object.tpf:35` through `object/tangible/storyteller/prop/pr_tiki_torch.tpf:3`,
`object/tangible/storyteller/prop/base/storyteller_prop_base.tpf:4`,
`object/tangible/furniture/base/furniture_base.tpf:15` and `object/tangible/base/tangible_base.tpf:1`.
Restart behavior in a running game is *unverified*.

**What it means for us.** Use `world` or `prop` for approved scenery. A local run of the driver
reader against the server and shared template chains found 159 scenery and six working
templates among the 165 prop rows. Two examples of the scripted set are
`object/tangible/storyteller/event_props/pr_anniversary_nyms_main.tpf:15` and
`object/tangible/storyteller/event_props/pr_lifeday_tree.tpf:15`.
The torch passed both placement guards (`drivers/swg-source/templates.ts:83–122,174–192`).
The bridge attaches the find interaction to `prop` and schedules expiry in minutes
(`script/gm/gm_bridge_player.java:989–1009`, `script/gm/gm_prop.java:19–79`).
For `world`, the service keeps and reapplies the change
(`drivers/swg-source/tools.ts:1378`, `drivers/swg-source/gm.ts:2859–2945`).
The torch template carries `storyteller.canBeDestroyable` and `invulnerable = false`
(`object/tangible/storyteller/prop/pr_tiki_torch.tpf:15–18`). The destructible-maker token
requires Storyteller ownership before checking that flag
(`script/systems/storyteller/destructible_prop_token.java:39–58,84–105`).
Direct creation in a running game and its visible menus are *unverified*.
