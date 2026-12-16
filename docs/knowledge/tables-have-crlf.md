# The game's tables have Windows line endings

**The fact.** Most of the game's datatables (`.tab`) and scripts (`.java`) end their lines with
CRLF. A few have LF, and one or two mix both. A `.tab` file is tab-separated: the first line holds
the column names, the second each column's type and default (`s[required]`, `i[0]`,
`e(NORMAL=0,ELITE=1)[NORMAL]`), and the rows follow. The build compiles each `.tab` to an `.iff`
that the server loads; the server never reads the `.tab`.

**How it was found.**

- `git ls-files --eol` in [swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc): of the
  `.tab` files, 15,611 are CRLF in the index and 311 LF; of the `.java` files, 5,507 and 201.
- In game, twice ([changelog](../history/CHANGELOG.md)): `find` dropped every match from a CRLF
  file and answered with empty text (server 0.5.1), and `catalog kind=place` found nothing because
  the last column of each row ended in `\r` (server 0.24.1).
- The build: `compile_tab` in `build.xml` of
  [swgsource-main](https://github.com/magaoidh-swg/swgsource-main) runs `DataTableTool` on every
  `.tab`.

**What it means for us.**

- Code that reads a table splits lines on `\r?\n` and trims the last column. A test of such code
  uses a fixture with CRLF.
- A change to a table or a script in the game's repository keeps the file's line endings. Set
  `core.autocrlf=false` in that clone, and look at the diff: a whole-file diff means the endings
  changed.
- A changed `.tab` needs the build's `compile_tab` and a new game image before the game sees it.
- The names check reads the `.tab` sources on disk, not the compiled tables
  (`drivers/swg-source/names.ts`); a table that cannot be read does not block a call.
