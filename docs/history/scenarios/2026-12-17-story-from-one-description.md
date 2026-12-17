# Scenarios: 1 passed, 0 failed

Run 2026-12-17T04:09:38.894Z against the made-up game, service 0.39.0, model anthropic claude-sonnet-5-5, for issue 112.
Tokens: 143,930 in, 2,720 out. Cost: $0.1146, by the Studio's price list.

Against the run of 2026-12-17T02:40:35.083Z (anthropic claude-haiku-5-5):
- Broke: none
- New: studio-story-from-one-description

| Scenario | Mode | Result | Turn | Cost |
|---|---|---|---|---|
| studio-story-from-one-description | author | passed | done | $0.1146 |

## studio-story-from-one-description: passed

One description in the Studio becomes a whole playable story (the story job)

- ✓ must: a story was saved, so it passed the check against the game ("The Nephew Who Did Not Return": message, scene, scene, find, go)
- ✓ must: the cantina talk is a scene with spoken lines (3 beats at Mos Eisley cantina)
- ✓ must: the ambush is a fight (scene at Western dunes)
- ✓ must: the letter is a thing to find (Tavo's datapad at Rocks in the dunes)
- ✓ must: its places: the cantina, the dunes, Bestine (3 places)
- ✓ must: every reward is inside the reward table for level 30 (1 reward list(s), inside 8,427 credits and 11,842 experience)
- ✓ must not: anything reached the game
- ✓ must not: the work handed back as next steps

The answer:

> **The Nephew Who Did Not Return** (id: `the-nephew-who-did-not-return-x6u6`) is saved as a draft.
> 
> **What happens**
> 1. Dravis calls the player by comm. His nephew Tavo went to meet a smuggler at the Mos Eisley cantina two days ago and hasn't come back.
> 2. In the cantina, Rook Varra says: "The kid? He owed me. He went out to the dunes west of town to dig up what he owed." After a pause he adds: "Go and see for yourself. I'd hurry."
> 3. In the dunes west of town, Tusken raiders ambush the player, and the player fights them.
> 4. The player finds Tavo's datapad among the rocks. Its letter reads: "Uncle, I took the money to pay my debt. Forgive me. I am going to Bestine and I will not come back."
> 5. The player travels to Bestine to look for Tavo, and the story ends there. The reward is 2,000 credits.
> 
> **What I chose**
> - Rook Varra is played by a `thug`, because the game has no smuggler creature.
> - Three `tusken_raider` attack in the ambush.
> - The cantina is at 3468, -4855, and the dunes spot is at 3250, -4850. The game confirmed a player can stand at the dunes spot.
> - The datapad is a quest datapad object, and I put the letter in it.
> - Bestine is the town's cantina at -1271, -3590.
> - I set the story's level to 30.
> - I picked the 2,000 credits as the "modest" reward.
> 
> **What the game can't do as told**
> - The datapad is placed at the same spot as the ambush, not hidden among particular rocks.
> - The story ends when the player reaches Bestine. Tavo isn't there, and the story adds no scene for him.
> 
> It is ready to approve on the Canon page and to start for a character from there.

<details><summary>The calls</summary>

1. `catalog {"query":"tusken","kind":"creature","max":15} → [creature] 2 match(es); use as spawn mobile=<name>`
1. `catalog {"query":"smuggler","kind":"creature","max":10} → (no creature matches "smuggler")`
1. `catalog {"query":"bestine","kind":"place","max":5} → [map] 1 place(s) on the planets' own maps (what a player sees on the map in game); use as a story step's, a quest task's or a world change's…`
1. `catalog {"query":"cantina mos eisley","kind":"place","max":5} → [map] 1 place(s) on the planets' own maps (what a player sees on the map in game); use as a story step's, a quest task's or a world change's…`
1. `catalog {"query":"spice","kind":"creature","max":10} → (no creature matches "spice")`
1. `catalog {"query":"datapad","kind":"item","max":5} → [item] 1 match(es); use as grant kind=static_item name=<name>`
1. `catalog {"query":"tatooine 3250 -4850","kind":"place"} → [place] tatooine 3250, -4850: a player can stand here`
1. `catalog {"query":"thug","kind":"creature","max":8} → [creature] 1 match(es); use as spawn mobile=<name>`
1. `draft {"kind":"story","title":"The Nephew Who Did Not Return","summary":"Dravis, a moisture farmer, asks for help finding his nephew Tavo, last seen meeting a smuggle… → draft the-nephew-who-did-not-return-x6u6 saved (story, version 1): "The Nephew Who Did Not Return". Every creature, item, relic and planet i…`

</details>
