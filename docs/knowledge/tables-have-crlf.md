# The game's tables have Windows line endings

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [The game's tables have Windows line endings](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/tables-have-crlf.md). Read it there. This note
keeps what is specific to this product.

**Seen with this product**, twice ([changelog](../history/CHANGELOG.md)): `find` dropped every
match from a CRLF file and answered with empty text (server 0.5.1), and `catalog kind=place` found
nothing because the last column of each row ended in `\r` (server 0.24.1). The counts in
[swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc) (`git ls-files --eol`): of the
`.tab` files, 15,611 CRLF and 311 LF; of the `.java` files, 5,507 and 201.

**What it means for us.**

- Code that reads a table splits lines on `\r?\n` and trims the last column. A test of such code
  uses a fixture with CRLF.
- A change in the game's repository keeps the file's line endings: `core.autocrlf=false` in that
  clone.
- A changed `.tab` needs the build's `compile_tab` and a new game image before the game sees it.
- The names check reads the `.tab` sources on disk, not the compiled tables
  (`drivers/swg-source/names.ts`); a table that cannot be read does not block a call.
