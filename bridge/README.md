# The GM bridge: a release of the game's side

swg-gamemaster talks to a SWG Source (NGE) server through the **GM bridge**: Java scripts in the
game's own script folder, a few edits to the game's files, and (for players' `/tell`s to an agent)
a small change to the C++ chat server. None of it is in upstream SWG Source. It lives in two forks:
[magaoidh-swg/swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc) and
[magaoidh-swg/swgsource-src](https://github.com/magaoidh-swg/swgsource-src), branch `magaoidh`.

A **release** carries exactly that, cut from given commits of the forks, so another server can
install it without reading either fork. It is named after the bridge's version, which the game
reports itself (`hello`): **`gm-bridge-<version>`**.

## What a release holds

| In the release | What it is |
|---|---|
| `files/dsrc/…/script/gm/gm_bridge.java`, `gm_bridge_player.java`, `gm_actor.java`, `gm_chronicle.java`, `gm_prop.java`, `gm_world.java`, `gm_news.java`, `…/script/library/gm_bridge_lib.java` | The bridge's own scripts, whole. New files in the game |
| `patches/dsrc.patch` | The edits to five of the game's files: `base_player.java` (attaches the player script at login), `base_class.java` (a tell from any chat name), `survey_tool_script.java` (the survey event), `terminal_newsnet.tpf` (the news on NewsNet terminals), `datatables/name/reserved.tab` (the agents' names reserved) |
| `patches/src.patch` | The chat server's change (`ChatServer.cpp`, `ConfigChatServer.*`: tells to the names in `[ChatServer] agentChatName` go to `logs/agent-inbox.jsonl`) and a guard in `CreatureObject.cpp` (an unknown expertise name no longer stops the game server). C++: only for tells, and it needs a build of the server |
| `install.sh` | The install step below |
| `release.json` | The bridge version and protocol, the commits it was cut from, the upstream bases, every file with its SHA-256 |
| `SHA256SUMS` | The same checksums, for `sha256sum -c` |

Beside the archive: `gm-bridge-<version>.tar.gz.sha256`, the archive's own checksum.

Which files make the bridge is [manifest.json](manifest.json). The patches are against the upstream
commits it names (`base`); they apply to a stock checkout at or near those commits.

## Install it on a stock SWG Source server

On the machine (or in the container) that holds your server's `swg-main` checkout, with `git`:

```bash
sha256sum -c gm-bridge-6.tar.gz.sha256
tar -xzf gm-bridge-6.tar.gz
cd gm-bridge-6 && sha256sum -c SHA256SUMS
./install.sh --check /swg-main      # what is there and what is not; changes nothing
./install.sh /swg-main              # add the scripts, apply the edits
```

`install.sh` checks every part first and changes nothing when one would not apply cleanly: a
script that is already there in another version, or an edit that conflicts. Run again, it leaves
what is installed as it is. It changes files under `/swg-main/dsrc` only (and `/swg-main/src` with
`--with-src`). Then, in this order:

1. **Compile** what changed, from `/swg-main`: `ant compile_java compile_tab compile_tpf` (the
   scripts, the reserved names, the NewsNet terminal's template).
2. **Configure.** Leave `[GameServer] gmBridgeEval` unset: it lets an agent run code inside the
   game, and nothing needs it. For tells only: `[ChatServer] agentChatName=GM,Support,Writer` (the
   names players `/tell`; comma-separated, no spaces) in `exe/linux/localOptions.cfg`, after
   `./install.sh --with-src /swg-main` and `ant compile_src` (the C++ server: a long build).
3. **Restart the game, with nobody online and after a backup of its database.**
4. **Check it** (below).

To take it out: reverse the patches (`git apply -R patches/dsrc.patch` in `dsrc`), delete the eight
files, compile and restart. The scripts do nothing unless the service calls them.

## Check it

With the swg-gamemaster stack beside the game:

```bash
docker compose exec core node /app/swg-source-mcp.mjs --bridge-check
```

It asks the running game `hello` and prints the bridge version, its protocol, every verb it
answers, whether eval is on, and what this service uses that the game lacks. Its exit code is 0 when
the game has everything the service uses, 1 when it does not (the lines say what to install), and 2
when the game cannot be asked (not running, or the wrong container). It changes nothing.

By hand, inside the game's cluster container:

```bash
cd /swg-main/exe/linux && printf '%s\n' 'game any runScript gm.gm_bridge hello id=h1' \
  | timeout 20 ./bin/ServerConsole -- -s ServerConsole serverAddress=127.0.0.1 serverPort=61000
```

The answer holds `OK h1 protocol=2 bridge=6 verbs=…`. No `OK` line at all, after the game has
started, means the scripts are not in the running game (or are older than bridge 1).

The chat server's change is seen by a tell: `/tell GM hello` from a test character, then
`logs/agent-inbox.jsonl` in `/swg-main/exe/linux` has a line `{"type":"tell","to":"GM",…}`.

## Cut a release (for the forks' maintainer)

From a clone of this repository, with read-only clones of the two forks:

```bash
node scripts/bridge-release.mjs \
  --dsrc ../swgsource-dsrc --ref gm-bridge-6 \
  --src ../swgsource-src --src-ref gm-bridge-6 \
  --out release
```

`--ref` and `--src-ref` take a tag or a commit. The script reads with `git show` and `git diff`
only, takes the version and protocol from `gm_bridge.java` at that commit, and **refuses a commit
that changed any file of the game the manifest does not name** (or does not change one it names),
so the manifest cannot fall behind the fork. It writes `release/gm-bridge-<version>/`, the archive
and its checksum. Leave out `--src` for a release without the chat server's patch.

**The steps around it, in the forks:**

1. Raise `VERSION` in `gm_bridge.java` with every change of the bridge (the forks' rule, and
   [the protocol's section 6](../docs/design/gm-bridge-protocol.md#6-versions)).
2. Tag the commit of each fork `gm-bridge-<version>` (`git tag -a gm-bridge-6 <commit>`; push the
   tag). The service's `BRIDGE_NEWEST` (`drivers/swg-source/hello.ts`) names the version it needs.
3. Cut the release as above, and attach the archive and its `.sha256` to a GitHub release
   `gm-bridge-<version>` of [magaoidh-swg/swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc/releases)
   (`gh release create gm-bridge-6 release/gm-bridge-6.tar.gz release/gm-bridge-6.tar.gz.sha256 -R magaoidh-swg/swgsource-dsrc`).
4. When a file of the bridge is added or a stock file gains an edit, add it to
   [manifest.json](manifest.json) in the same change: the script refuses until it is there.
