# Web application

The pages of swg-gamemaster: what the game master is doing (Now, Stories, Characters, Activity,
Events), what people write under Story content (Server lore, the Roadmap), and the chat with the
Writer, the authoring agent (the Writers' room).

React, TypeScript, Tailwind, shadcn/ui and assistant-ui, built with Bun and Vite.

```bash
bun install
bun dev          # http://localhost:5173, with /api and /studio proxied (GM_CORE_URL, GM_STUDIO_URL)
bun run build    # dist/
```

It talks to two services through relative paths: the game master service's data API under `/api`,
and the studio service under `/studio`. In the stack, the image built from this folder serves the
build with Caddy and routes those paths (`Caddyfile`), and `/mcp` for agents.

`src/components/ui` is shadcn/ui; the chat thread and its parts (`thread.aui.tsx` and the files it
imports) come from assistant-ui's registry. Both are copied in, and ours to change.
