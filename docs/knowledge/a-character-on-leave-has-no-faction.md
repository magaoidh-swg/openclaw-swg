# A character on leave has no faction, as the game reports it

**The fact.** For a player, the game's `factions.getFaction` answers the faction's name only while
the character's war status is covert or declared; for a status of neutral it answers nothing
(`null`), whether the character never joined a side or is on leave from one
(`script/library/factions.java:266-280`). On leave is a status of neutral with a faction still
aligned (`isOnLeave`, `factions.java:1489-1492`). So:

| The character | `situation`, under CHARACTER | `inspect` |
|---|---|---|
| A Rebel or an Imperial, covert | `faction: Rebel (combatant)` | `faction=Rebel` |
| A Rebel or an Imperial, declared | `faction: Imperial (special forces)` | `faction=Imperial` |
| On leave | `faction: on leave` | `faction=null` |
| Never joined a side | `faction: neutral` | `faction=null` |

`situation` writes the line with `factionOf` (`script/gm/gm_bridge_player.java:1137-1144`) and adds
`, war rank <n>` after it for a rank above 0 (`:1254-1259`); the level is on the line before,
`profession: <name> (<template>), level <n>` (`:1252`). `inspect` writes
`level=<n> … faction=<getFaction>` (`:523`), Java's `null` for nothing.

**How it was found.** Read in the source of the `magaoidh` branch of `swgsource-dsrc` (issue #496).
Not yet seen on a live game: *unverified* there.

**What it means for us.**

- Who an entry is for (`scope.sides`, #496) counts a character on leave as neutral: that is what the
  game itself says of them. A side read is `rebel`, `imperial` or `neutral`, and nothing else
  (`sideOf`, `drivers/swg-source/who.ts`).
- `inspect` cannot tell on leave from never joined; `situation` can. Nothing the service does needs the
  difference.
- A faction word the service does not know, or no line at all (the part failed, an older bridge), is
  not known, and never read as neutral.
