# Ordinary speech is heard at 50 m

**The fact.** A listening actor reports `heard` for whatever speech the game hands it. The actor
script does not measure a distance (`OnHearSpeech` in `script/gm/gm_actor.java`). The 16 m figure
on that script (`NEAR_RANGE`) is only the trigger volume that writes `near` and `left`.

On the ground the game hands an object the speech when the object meets a sphere around the
speaker. The sphere's radius is the chat type's volume, and the volume is a distance in metres.
Ordinary speech uses the default volume, 50. A yell and a shout are 100. An emote said as chat is
25. A whisper is 25 and private: anyone who is not the target is handed an empty line, and the
actor script writes no `heard` for an empty line.

In space, everyone in the speaker's ship hears it, and other player ships hear it within the same
radius when the speaker is at a station.

**How it was found.** The volumes are the chat table
`sku.0/sys.shared/compiled/game/chat/spatial_chat_types.mif` (the empty name is the default, 50;
`yell` and `shout` 100; `whisper` and `emote` 25). `SpatialChatManager::getVolume`
(`src:engine/shared/library/sharedGame/src/shared/core/SpatialChatManager.cpp`) returns a type's
volume, or that default when the type has none, which is every type but those four, including a
type the server does not know. `commandFuncSpatialChat` reads that volume, and
`ServerObject::speakText` (`src:engine/server/library/serverGame/src/shared/object/ServerObject.cpp`)
uses it as the radius passed to `ServerWorld::getSpatialChatListeners`. On the ground that is
`findObjectsInRange`, a sphere of that radius (`SphereTree::findInRange`). The same tree's sizes
are metres (`SphereTree.h`, "a 1 meter sphere"). `hearText` then runs `OnHearSpeech` with no
further distance check. A private type is emptied for anyone who is not the target before that
call, and `gm_actor.java` returns without an event when the text is empty. Which chat-type name
the client sends for an unprefixed line was not read: it does not change the radius, because an
unknown type uses the default too.

**What it means for us.**

- A word said to a herald or any other listening character is heard at 50 m for ordinary speech.
  Standing within 16 m is only `near` and `left` (`HERALD_REACH_M` in `packages/core/attendance.ts`).
- A rule that acts on `heard` must not treat 16 m as how far the word carries.
- A whisper does not arrive as `heard`. A shout carries 100 m.
