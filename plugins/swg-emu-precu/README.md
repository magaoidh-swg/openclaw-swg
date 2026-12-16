# swg-emu-precu

OpenClaw channel plugin for a SWGEmu (Core3) Pre-CU server: staff talk to the agent in game with
`/tell`, and it answers in tells, through the Core3 REST API. How it works and how to set it up:
[CHAT.md](CHAT.md). What staff can ask: [EXAMPLES.md](EXAMPLES.md).

It registers **no tools**. The agent's tools come from the
[swg-gamemaster server](../../docs/mcp-server.md) run with the `core3` driver: add it under
`mcp.servers` in `openclaw.json` and allow `<server name>__*` for the agent. Every tool is
documented in [docs/tools/core3.md](../../docs/tools/core3.md); the driver's settings and what the game
server's image must provide are in [docs/core3.md](../../docs/core3.md).

The plugin has no settings of its own. The channel is set under `channels.swg-emu-precu`
([CHAT.md](CHAT.md#config)).

## Install

From a tarball:

```bash
openclaw plugins install ./openclaw-swg-emu-precu-0.8.0.tgz
```

Once tag `swg-emu-precu-v0.8.0` is published on `magaoidh-swg/swg-gamemaster`:

```bash
curl -LO https://github.com/magaoidh-swg/swg-gamemaster/releases/download/swg-emu-precu-v0.8.0/openclaw-swg-emu-precu-0.8.0.tgz
curl -LO https://github.com/magaoidh-swg/swg-gamemaster/releases/download/swg-emu-precu-v0.8.0/openclaw-swg-emu-precu-0.8.0.tgz.sha256
sha256sum -c openclaw-swg-emu-precu-0.8.0.tgz.sha256
openclaw plugins install ./openclaw-swg-emu-precu-0.8.0.tgz
```

`scripts/release.sh` in this repository builds that tarball and checksum locally and
prints the `gh release create` command without running it. CI runs it on a
tag `swg-emu-precu-v*`.

The package name is `openclaw-swg-emu-precu`, so the tarball is
`openclaw-swg-emu-precu-<version>.tgz`, which is also `openclaw-<id>-<version>.tgz`
for the plugin id `swg-emu-precu`.

## Enabling it for one agent

In `openclaw.json`:

- Add `swg-emu-precu` to `plugins.allow`, and `plugins.entries.swg-emu-precu` with `enabled: true`.
- Add `channels.swg-emu-precu` and a binding that routes it to the agent that runs your server
  ([CHAT.md](CHAT.md#config)).
- Give that agent, and no other, the swg-gamemaster server's tools: allow `<server name>__*` for
  it, where `<server name>` is the name the server has under `mcp.servers`.

`plugins.allow` and `plugins.entries` do not hot-reload; they need a gateway
restart. The game server is not restarted.
