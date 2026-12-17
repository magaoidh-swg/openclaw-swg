# Getting started on your own test server

For someone who runs their own SWG Source (NGE) server in Docker and wants to try swg-gamemaster
beside it. It has two parts: the steps for a person, and one prompt you can give to your own
coding agent so that it does the same steps with you.

**Use a test server.** A server with nobody on it but you, that you can rebuild, with a backup
of its database. The game master service gets the host's Docker socket and, with the main token,
can change any character and stop the game.

Steps marked **rough** have not been done by anyone but the project's author, or need a file
edited by hand. If one fails for you, that is worth an issue.

## What you end up with

| | |
|---|---|
| A web application at `http://<host>:8080/` | See what agents did, write and approve the world's canon, chat with an authoring agent, approve what waits |
| An MCP endpoint at `http://<host>:8080/mcp` | Any MCP client (a coding agent, an agent host) gets the tools, with a token that carries its mode |
| Tools that read your server | `status`, `online`, `logs`, `find`, `read`, `catalog`, `sql`. These work without the bridge |
| Tools that act in the game | Everything else. These need the bridge in your game (step 1) |
| Players talking to an agent with `/tell` | Not part of this guide's first run. It needs a changed chat server and an agent host with a plugin (step 7) |

## What you need

- A host with Docker and Docker Compose: Linux, or Docker Desktop (the service mounts
  `/var/run/docker.sock`, which Docker Desktop provides too), or WSL2 (**rough**).
- `curl` and `openssl` on that host (the downloads and the tokens below), and `git`. Until the
  bridge's release is published (step 1), also Node.js 22 to cut it yourself.
- Your SWG Source server running **on the same Docker host**, as one cluster container with the
  server checkout at `/swg-main`, and an Oracle container with `sqlplus` in it. That is what the
  `docker/` folder of upstream [SWG-Source/swg-main](https://github.com/SWG-Source/swg-main)
  builds (its `README.md` there): if you have no server yet, build that first. Another path can be
  set in a settings file (`swgMainDir`, [mcp-server.md](mcp-server.md#settings)); the compose file
  does not mount one, so that is **rough**.
- A test account and character you can log in with.
- A model: an API key for Anthropic (recommended), xAI or OpenAI. A subscription cannot be used
  ([why](proposals/subscription-sign-in.md)). A local Ollama with a model that supports tools can be
  used, but the models one machine runs were not good enough for this server's jobs
  ([stack.md](stack.md#models-the-settings-page)).
- Time: the game's own build from source takes hours (it compiles the whole C++ server), and
  compiling the bridge into it a while more. The stack itself is up in minutes: its three images
  are pulled without signing in.

## Part 1: the steps, for a person

### 1. The bridge in your game (rough)

The **GM bridge** is the game's side of the product: eight Java scripts in the game's own script
folder, edits to five of the game's files, and (only for players' `/tell`s to an agent) a change
to the C++ chat server. It is not in upstream SWG Source. It comes as a **release**,
`gm-bridge-<version>`, with an install step: what it holds and how it is made are in
[bridge/README.md](../bridge/README.md). This service needs **GM bridge 6**, and knows **bridge 7**,
which also takes a template's scripts off what the game master places
([the protocol](design/gm-bridge-protocol.md#what-a-placed-object-keeps-bridge-7)). The steps name
`gm-bridge-6`, the release published; with `gm-bridge-7` published, use it the same way.

1. **Get the release.** Download `gm-bridge-6.tar.gz` and `gm-bridge-6.tar.gz.sha256` from the
   [releases of magaoidh-swg/swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc/releases).
   If it is not published there yet, cut it yourself (Node.js 22 and `git`; full clones, not
   shallow ones, since the script compares with the upstream commits the forks started from):

   ```bash
   git clone https://github.com/magaoidh-swg/swg-gamemaster.git
   git clone https://github.com/magaoidh-swg/swgsource-dsrc.git
   git clone https://github.com/magaoidh-swg/swgsource-src.git
   cd swg-gamemaster
   node scripts/bridge-release.mjs --dsrc ../swgsource-dsrc --ref magaoidh --src ../swgsource-src --src-ref magaoidh --out release
   cd release
   ```

   It prints the version and the archive's SHA-256 ([more](../bridge/README.md#cut-a-release-for-the-forks-maintainer)).
2. **Install it** where your `swg-main` checkout is (inside the cluster container, or on the host
   if it is mounted), with `git`. The patches apply to upstream `SWG-Source/dsrc` as it is on
   `master` today, and to the commit the forks started from:

   ```bash
   sha256sum -c gm-bridge-6.tar.gz.sha256 && tar -xzf gm-bridge-6.tar.gz && cd gm-bridge-6
   ./install.sh --check /swg-main     # what is there; changes nothing
   ./install.sh /swg-main             # adds the scripts and the edits; changes nothing if one would not apply
   ```

3. **Compile** from `/swg-main`: `ant compile_java compile_tab compile_tpf`.
4. Leave `[GameServer] gmBridgeEval` unset. It lets an agent run code inside the game, and nothing
   in this guide needs it.
5. **Restart the game, with nobody online, after a backup.** If your game runs from an image, the
   installed files must be in the image you run: install into the checkout the image is built from,
   and rebuild it.

Another way is to build your test server from the forks (**rough**):
[magaoidh-swg/swgsource-main](https://github.com/magaoidh-swg/swgsource-main), branch `magaoidh`,
is upstream `swg-main` with its submodules pointed at the forks. Its `docker/Dockerfile` takes the
repository and the branch as build arguments (`SWG_MAIN_REPO`, `SWG_MAIN_REF`); the compose file
beside it passes only the branch, so add the repository to its `args`. **As it is, that build has no
bridge**: its `ant git_update_submods` checks out each submodule's `*_branch` from
`build.properties`, which is `master`, and the forks' `master` is upstream. Add these two lines to
`docker/swg.properties` before you build (it becomes `local.properties`, which wins over
`build.properties`; issue #278 is to put them in the fork):

```properties
src_branch = magaoidh
dsrc_branch = magaoidh
```

Every input of that build was checked to resolve on another machine (the clone, the five forks'
branches, the base images `ubuntu:18.04` and `gvenzl/oracle-free:23-slim`, the CMake and Oracle
client downloads); the build itself, hours of compiling, was not run there.

**Check it.** From the Docker host, with your cluster container's name:

```bash
docker exec <cluster container> sh -c 'cd /swg-main/exe/linux && printf "%s\n" "game any runScript gm.gm_bridge hello id=h1" | timeout 20 ./bin/ServerConsole -- -s ServerConsole serverAddress=127.0.0.1 serverPort=61000'
```

The answer holds `OK h1 protocol=2 bridge=6 verbs=…`: the version and every verb the bridge
answers. Nothing, after the game has started, means the scripts are not in the running game. Once
the stack runs (step 5), `docker compose exec core node /app/swg-source-mcp.mjs --bridge-check`
says the same and whether it is everything this service uses.

### 2. The stack

```bash
mkdir swg-gamemaster && cd swg-gamemaster
curl -fsSLO https://raw.githubusercontent.com/magaoidh-swg/swg-gamemaster/main/deploy/compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/magaoidh-swg/swg-gamemaster/main/deploy/.env.example
```

The three images are public: `docker compose pull` needs no sign-in.

**One stack of this name per Docker host.** The compose file names its project `swg-gamemaster`.
If `docker compose ls` already shows a project of that name on this host (another stack of this
product), do not start this one under it: give this one its own name and port, with `-p <name>`
on every `docker compose` command (or `COMPOSE_PROJECT_NAME=<name>` in `.env`) and another
`GM_PORT`. Its containers, network and volumes then carry that name.

### 3. Tokens and the game's containers

Edit `.env`:

| Value | Set it to |
|---|---|
| `GM_TOKEN` | `openssl rand -hex 32`. The developer's token: every tool, and nobody is asked. Give it only to an agent you would give a shell on this host |
| `GM_TOKEN_AUTHOR` | Another `openssl rand -hex 32`. The Studio's token. The saved API keys are encrypted with it: do not change it later |
| `GM_RUNNER_KEY` | Another `openssl rand -hex 32`. The runner's own key: it answers players' tells and reads their kept conversations. Empty, the author token does it, and the Settings page warns |
| `GM_DB_PASSWORD` | `openssl rand -hex 24`. The stack's own PostgreSQL, not the game's database |
| `GAME_SERVER_CONTAINER`, `GAME_DATABASE_CONTAINER` | The names `docker ps` shows for your cluster and Oracle containers |
| `GAME_DB_CONNECT` | The `sqlplus` connect string as it works inside the Oracle container: `<user>/<password>@localhost/FREEPDB1` |
| `GM_SERVER_NAME` | What the authoring agent calls your server |
| `GM_WEB_ACTIONS` | `on` for a test server on a network you trust: you can then make agents' tokens, approve, and run tools from the pages. The pages have no sign-in unless you set a password ([stack.md](stack.md#sign-in)) |

Leave the other tokens empty: step 6 makes tokens on a page.

### 4. A model

The recommended set-up is Claude with an API key. Leave `GM_MODEL_PROVIDER=anthropic` and
`GM_MODEL_ID` empty as `.env.example` has them, and enter the key on the Settings page after the
start: it is stored encrypted and never shown again. Each job then uses its recommended model:
Claude Haiku 5.5 at low effort where players wait for an answer, Claude Sonnet 5.5 at low effort for
the Studio's writing. Another provider, until you choose on the Settings page:

| Provider | Set |
|---|---|
| Anthropic | `GM_MODEL_PROVIDER=anthropic`; the key on the Settings page or in `GM_MODEL_API_KEY` |
| xAI | `GM_MODEL_PROVIDER=xai`, `GM_MODEL_API_KEY` |
| OpenAI, or a compatible server | `GM_MODEL_PROVIDER=openai`, `GM_MODEL_API_KEY`, `GM_MODEL_ID`, and `GM_MODEL_BASE_URL` for a compatible server |
| Ollama, a model on your own machine | `GM_MODEL_PROVIDER=ollama`, `GM_MODEL_BASE_URL=http://<address the containers can reach>:11434`, `GM_MODEL_ID=<a model with tool support>`. Not recommended: see the warnings on the Settings page |

### 5. Start it, and check it

```bash
docker compose up -d
docker compose ps
curl -fsS http://localhost:8080/healthz
curl -fsS http://localhost:8080/studio/health
```

Both answer when their service is up. `healthz` says nothing about the game. Then the bridge:

```bash
docker compose exec core node /app/swg-source-mcp.mjs --bridge-check
```

It prints the bridge the running game reports and ends with `ok` when it is everything this
service uses; exit code 1 names what is missing, 2 means the game cannot be asked (a wrong
`GAME_SERVER_CONTAINER`, or the game is not up). The check came after release 0.39.0: with that
image the command starts a second service, which stops with `EADDRINUSE`; ask `hello` by hand
instead (step 1).

Then open `http://<host>:8080/`:

| Page | What you should see |
|---|---|
| Now | Who is online, once you log in with your test character |
| Tools, then `status` | Run it (needs `GM_WEB_ACTIONS=on`). It reports your two containers, whether the cluster is ready, and the last save. A part it cannot read says `unknown` with the reason: a wrong container name shows here |
| Tools, then `inspect` | With your test character online, give its first name. An answer with level, profession and place has gone through the bridge and back. "Is the GM bridge deployed?" means step 1 is not done |
| Settings | "Try it" beside Studio chat: the model answers one sentence |
| Studio | Ask for a short theme for your server. The agent looks at the canon and saves a draft; the Canon page shows it for you to approve |
| What the words mean | Every term the pages use |

### 6. Connect an agent of your own (optional)

On the Agents page, choose an agent, **Connect a program**, and copy its key: it is shown once.
For a first try choose **QA**, and put your test character on the test list on the Modes page:
that agent can change only that character. A QA or Developer key can run code in the game, so the
page makes one only behind a password (`SWG_MCP_WEB_PASSWORD`), and asks for it again. With the
web application open, set `GM_TOKEN_QA` in `.env` instead (`openssl rand -hex 32`) and run
`docker compose up -d core`: that value is the key.

```bash
claude mcp add --transport http swg http://<host>:8080/mcp --header "Authorization: Bearer <the token>"
```

Any MCP client that speaks Streamable HTTP with a header works the same way
([mcp-server.md](mcp-server.md#connect-a-client)). Ask it for the server's status. Its calls are
on the Agent activity page under the name you gave it.

### 7. Players talking to an agent in game (rough, and not needed to try the product)

A player's `/tell` reaches an agent only when three more things are there:

1. A chat server built with the change in
   [magaoidh-swg/swgsource-src](https://github.com/magaoidh-swg/swgsource-src) (branch
   `magaoidh`, the commits that add the agent chat inbox), and `[ChatServer] agentChatName=<a
   name>` in the game's configuration. This is C++: it needs a build of the server.
2. An agent host that can be woken by a message. The plugin in this repository is written for
   OpenClaw ([plugins/swg-source-nge](../plugins/swg-source-nge/README.md)).
3. That host's configuration: the MCP server entry, the agent, the channel.

A design that removes the second and third is in
[proposals/agents-inside.md](proposals/agents-inside.md). It is not built.

### Stopping, and removing it

`docker compose down` stops the stack and keeps its data. `docker compose down -v` also deletes
its database and the change journal. Neither touches the game. The bridge scripts do nothing
unless they are called; to take them out, remove the files and the marked lines and rebuild.

## Part 2: give this to your coding agent

Copy everything in the box into a coding agent that can run commands on the Docker host (Claude
Code, or another). It is written so that the agent asks before it changes anything.

```text
You are helping me try swg-gamemaster (https://github.com/magaoidh-swg/swg-gamemaster), an
add-on that lets AI agents work inside a Star Wars Galaxies server, on my own TEST server. Read
docs/getting-started.md in that repository first and follow it; this prompt is the order of
work and the rules. If the document and this prompt disagree, stop and tell me.

RULES
- This is for a test server only. First ask me: is this a test server, is anyone but me playing
  on it, and do I have a backup of its database? If players use it or there is no backup, stop.
- Ask me before every command that installs something, writes or edits a file, builds an image,
  or starts, stops or restarts a container. Show the command and say what it does. Commands that
  only read (docker ps, docker inspect, curl to a health address, reading a file) need no
  question.
- Never restart or rebuild the game server without my yes in this conversation, and never while
  someone is online.
- Never print a token, a password or an API key back to me after it is written to a file, and
  never put one in a command that is saved to shell history when a file will do.
- Never set gmBridgeEval, never give the main token (GM_TOKEN) to anything but me, and never
  open port 8080 to the internet.
- Never run docker compose down -v, never delete a volume, never write to the game's database.
- Do not claim a step worked until you have run its check and shown me the output. If a step is
  marked rough in the document and fails, say so and stop; do not work around it.

STEP 0: LOOK
- docker version and docker compose version. Stop if either is missing. Check that curl, openssl
  and git are there; say which are missing and ask before installing any.
- docker ps: find the game's cluster container and its Oracle container. Ask me to confirm both
  names. Check that the cluster container has /swg-main/exe/linux/bin/ServerConsole. If the
  layout is different, tell me what you found and stop. If there is no game at all, tell me that
  this needs a SWG Source server first (the document's "What you need") and stop.
- docker compose ls: if a project named swg-gamemaster is already there, this stack needs its own
  project name (-p, on every docker compose command) and its own port; ask me for both.
- Check that port 8080 on this host is free, or ask me for another (GM_PORT).
- Ask me which model I will use: an API key for Anthropic (recommended), xAI or OpenAI; a local
  Ollama and its address only if I have no key. Do not ask me to paste the key into this chat: tell me which line of .env to fill in
  myself, or to enter it later on the Settings page.

STEP 1: THE BRIDGE
- Run the check from the document (docker exec ... gm.gm_bridge hello id=h1). If the answer holds
  "OK h1" and "bridge=6" (or higher), the bridge is there: go to step 2.
- If not, explain the two ways in the document (install the release gm-bridge-6 with its
  install.sh, or build the test server from the forks) and let me choose. Run install.sh --check
  first and show me its output. Both need a compile or a rebuild, and a restart of the game. Do
  nothing here without my yes for each command. After the restart, run the check again.
- If I do not want to change the game today, go on without it: the reading tools work, and say
  clearly at the end that the tools that act in the game will not.

STEP 2: THE STACK
- Make a folder, download deploy/compose.yml and deploy/.env.example (as .env) from the
  repository's main branch, and show me both before anything is started.
- Fill .env: make GM_TOKEN, GM_TOKEN_AUTHOR, GM_RUNNER_KEY and GM_DB_PASSWORD with openssl rand, set the two
  container names and the database connect string (ask me for the game database's user and
  password; test it with sqlplus inside the Oracle container before you write it), the server's
  name, the model, and GM_WEB_ACTIONS=on only if I say this network is trusted. Set the file's
  permissions so only I can read it.
- docker compose pull (the images are public: no sign-in). If they cannot be pulled, tell me; do
  not build from source without asking.
- docker compose up -d (with -p <name> if step 0 found another swg-gamemaster project).

STEP 3: CHECK
- docker compose ps: four services, all running, the database healthy.
- curl http://localhost:8080/healthz and http://localhost:8080/studio/health (the port of GM_PORT).
- Ask me to open http://<host>:8080/ and run "status" on the Tools page, or connect yourself
  over MCP if I give you a QA key (GM_TOKEN_QA in .env, not the main token), and call status.
  Read every line of the answer: a part that says unknown has a reason; fix what it names.
- docker compose exec core node /app/swg-source-mcp.mjs --bridge-check, and show me its output.
- If the bridge is there: ask me to log in with my test character, then run "inspect" for it.
  An answer with its level and place has been through the bridge.
- Ask me to click "Try it" on the Settings page for Studio chat.

STEP 4: REPORT
Tell me, in a short list: what is running and at which address; where the tokens are (the file,
never the values); which checks passed, with their output; what does not work yet and why
(in-game tells are not part of this set-up); and how to stop it (docker compose down, which
keeps the data).
```

## Where to go next

- [stack.md](stack.md): every page, the models, sign-in, backup.
- [mcp-server.md](mcp-server.md): the modes, approvals, budgets, every setting.
- [design/game-master.md](design/game-master.md): how it works, and what survives a restart.
- [design/gm-bridge-protocol.md](design/gm-bridge-protocol.md): what the bridge answers.
