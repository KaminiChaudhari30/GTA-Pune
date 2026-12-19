# GTA Pune (prototype)

Browser-based top-down open-world hustle game set in a compressed Pune —
autos, PMPML buses, chai stalls, delivery jobs. **Working title only:**
"GTA Pune" is a prototype name and must be renamed before any public or
commercial release (Rockstar trademark). No Rockstar/Google/real-brand
assets are used anywhere.

**Plan:** 2D MVP first (Phaser), then a planned migration to 3D (Three.js)
reusing the same JSON map data and pure-logic systems. See `prd.md`,
`design.md`, `architecture.md`, `task.md`, `agents.md`, `memory.md`.

## Run (development)

Requires Node.js 18+.

```bash
npm install
npm run dev
```

Other scripts: `npm run build` (typecheck + production build to `dist/`),
`npm run preview`, `npm run typecheck`, `npm test`.

> Note (2026-12-19): the scaffold was written before the dev machine's
> shell was verified — PowerShell on this machine currently crashes on
> startup due to a malformed environment variable. If `npm` fails, run the
> commands from `cmd.exe`, or fix the offending user `PATH`/env entry first.
> Milestone 0 is only considered verified once `npm run dev` has actually
> been run and the Menu → Game → HUD chain seen on screen.
"# GTA-Pune" 
