# swg-source-cuh

OpenClaw plugin for the **CU hybrid** era: the private fork of SWG Source
(`swgcu-*` repositories) that brings the original professions back in a CU-like
state on the NGE client. Same engine as the NGE era: `swg-main` C++ server, Java game
scripts, Oracle world database, run in Docker.

**Scaffold.** It registers nothing yet. What it will carry, one plugin per era like
[`swg-emu-precu`](../swg-emu-precu):

| Part | Plan | Issue |
|------|------|-------|
| Tools `cuh_*` | The SWG Source driver from [`swg-source-nge`](../swg-source-nge) with a CU-hybrid profile, plus command types for the fork's own systems | #30 |
| Channel `swg-source-cuh` | Staff talk to the agent in game, as for NGE | #31 |
