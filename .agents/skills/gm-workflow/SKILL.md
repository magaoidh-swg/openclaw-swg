---
name: gm-workflow
description: How a change to swg-gamemaster goes from a GitHub issue to a merged, released pull request - the issue, the branch, tests, checks, trying it for real, documents, the changelog's Unreleased heading, store migration numbers, what was learned, and who releases. Use at the start of any task in this repository, and before opening an issue or a pull request.
---

# From an issue to a merged change

Read [AGENTS.md](../../../AGENTS.md) first: sections 1 and 2 say what every change is held to.
This skill is section 4 as steps.

## Steps

1. **The issue.** Work comes from an issue in `magaoidh-swg/swg-gamemaster`. Read it and what it
   links to: `gh issue view <n> -R magaoidh-swg/swg-gamemaster`. It must say why, what, and "done
   when". If it does not, write that into it first. Always pass `-R`: `gh` can pick another
   repository.
2. **Look before you build.** Find the system the game already has
   ([AGENTS.md](../../../AGENTS.md) section 7, then
   [game-systems.md](../../../docs/proposals/game-systems.md)). Read
   [what we know about the engines](../../../docs/knowledge/README.md) for the area you touch.
3. **A branch for the issue**, from `origin/main`. One issue, one branch, one pull request.
4. **A store migration?** Say in the issue which number the change takes, before you write it
   (skill `gm-store`).
5. **Write the change with its tests.** Rules go in a file without React or I/O and get unit
   tests. The made-up game plays the game's part (skill `gm-checks`).
6. **Run every check and read the whole output** (skill `gm-checks`).
7. **Try it for real** when it touches the game, a model or a page: a browser against the
   service built from your branch (skill `gm-web-page`), or the game with a test character (skill
   `gm-in-game-test`). Write down what you saw and what you could not try.
8. **Documents with the change**, all in the same pull request:
   - `README.md`: the status table, when what works has changed.
   - `docs/design/game-master.md`: a diagram for a new flow, and the answers to "what survives a
     restart".
   - `docs/stack.md` for anything a person running it must know; `docs/mcp-server.md` for a
     setting.
   - `docs/history/CHANGELOG.md`: an entry under `## Unreleased` at the top. Start it with "Read
     this before you update a running server" when a default, a migration or a behaviour changes.
   - A new term a page uses: `apps/web/src/lib/words.ts`.
9. **Write down what you learned** ([AGENTS.md](../../../AGENTS.md), "When you learn
   something"): a fact about an engine in `docs/knowledge/`, a way of working in a skill here, a
   decision in the section it belongs to.
10. **The pull request.** `gh pr create -R magaoidh-swg/swg-gamemaster --base main`. The template
    asks for why, what, how, what was checked and what was learned. End with `Closes #<n>`.
    Title: `feat: …`, `fix: …`, `docs: …` or `chore: …`, with the issue number.
11. **Wait for CI.** If `main` moved and there is a conflict, merge `origin/main` into the branch
    and resolve; do not rebase a branch someone is reviewing.
12. **Merge is a squash merge, and the owner's decision.** Do not merge your own pull request
    unless you were told to.

## Releases

- A feature pull request does not change the version. Its changelog entry sits under
  `## Unreleased`.
- A release is a pull request of its own, `chore: release <version>`:
  `node scripts/bump-version.mjs <version>` sets the version in every file that carries it
  (`tests/version.test.ts` checks the drivers), and the `## Unreleased` heading becomes
  `## Server <version>` with a new empty `## Unreleased` above it.
- After that merge, the tag `v<version>` publishes the three images (`.github/workflows/ci.yml`,
  job `image`). A plugin has its own version and tag, `<plugin id>-v<version>`.
- A release is made when the owner asks for one.

## Rules that are easy to break

- The repository is public: no address or name of a real server, no real player's character, no
  key, in a commit, a test, an issue, a pull request or a picture.
- History is kept only in `docs/history/`. Every other document says what is true now;
  `tests/docs.test.ts` fails on phrases that tell how the repository got here.
- When a change conflicts with a principle of AGENTS.md section 2, stop and say so in the pull
  request. Do not work around it.

## Done means

[AGENTS.md](../../../AGENTS.md) section 6.
