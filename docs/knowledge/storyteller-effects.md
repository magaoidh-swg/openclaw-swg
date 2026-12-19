# Storyteller effects have two delivery paths

**The fact.** An immediate effect can be sent to selected clients at a location.
The Storyteller path uses a short-lived invisible controller for location effects and
can also play an immediate effect on an object. Its static effects store an active effect
on the host and replay it through a trigger volume.

**How it was found.** The token data includes 26 `immediate_effect` rows for `.cef` assets
and seven `static_effect` rows for `.prt` assets
(`datatables/item/master_item/storyteller_item.tab:3–1739`, example :6).
`script/systems/storyteller/effect_controller.java:19–89,102–132` shows the immediate
location call, the 30-second controller cleanup, cleanup on initialization, and the
static effect's host state and 100 m volume. The initial audience is filtered from
players within 165 m by `allowedToSeeStorytellerObject`. That includes the owner and assistants as well as members
(`script/library/storyteller.java:688–727`). The controller uses
`playersInStory != null || playersInStory.length > 0` at :40, which can dereference
null and admits an empty non-null list. The location native sends a message to the
specified clients with no object creation
(`src:engine/server/library/serverScript/src/shared/ScriptMethodsClientEffect.cpp:462–493`).

**What it means for us.** An immediate scene effect can use the native directly with the
shipped effect names and a checked recipient list. The current scene beat schema covers
speech, emotes, narration, waiting and ambushes
(`drivers/swg-source/tools.ts:538–550`, `drivers/swg-source/storyrun.ts:496–515`).
Rendering, actual recipients in play and the client's handling of an unknown effect
name are *unverified*.
