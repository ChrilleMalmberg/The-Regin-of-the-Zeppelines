# The Reign of the Zeppelines — v3.0 "Claude Edition"

A retro WW2 side-scrolling shoot 'em up in the spirit of Gradius, R-Type, Thunder Force, U.N. Squadron and Steel Empire. Fly Britain's HMS Victory propeller fighter, America's USS Enterprise jet bomber or Germany's Graf Zeppelin war zeppelin through six stages, from the London Blitz to Hiroshima Bay. It runs in the browser and as an offline Windows desktop game.

**Download for Windows:** see [Releases](https://github.com/ChrilleMalmberg/The-Regin-of-the-Zeppelines/releases). Unzip and run `The Reign of the Zeppelines.exe` (unsigned: click *More info → Run anyway* if SmartScreen asks).

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Move | Arrows / WASD | Stick / D-pad |
| Main cannon (hold) | Space / Z | A / RT |
| Missiles (hold) | V / B | X / LT / LB |
| Activate power-up | X | B / Y |
| Special | C | RB |
| Pause / Options / Mute | P / O / M | Start |

## Features

- **Six stages**, each with its own original FM music, a mid-boss and an end boss.
- **Power bar (Gradius style):** SPEED · DOUBLE · MISSILE · CANNON · TURRET · ?
- **Turrets:** one top and one bottom turret bolted to your craft, auto-firing up and down at 75% of a main shell.
- **Cannon heat:** 20 s of continuous fire is fine; 20–24 s gives a buzzer, clicks and jams; at 24 s the gun overheats for 2 s. Turrets keep firing.
- **Missiles:** 50-round rack on their own trigger, homing on the largest enemy, twice the cannon damage at half its rate. Pickups refill.
- **Critical damage:** on the last armour bar your craft burns, smokes and sparks, and the pilot shouts once.
- **Boss encounters:** waves stop, the music fades, a WARNING klaxon, then a dedicated boss theme. Bosses visibly smoke, burn and fail as they lose health.
- **Boss deaths:** slow-motion opening blast, spreading fire and debris, a catastrophic explosion, silence, then "Enemy Down", a victory melody and the stage music. Every stage ends with a CLEAR fanfare.
- Pilot radio voices per nation, separate music/effects/voice volume, three difficulties.

## Development

Built with TanStack Start + Vite; the game itself is a plain canvas + WebAudio engine in `src/game/` (no game libraries). See `AGENTS.md` for the architecture notes.

```sh
bun install      # or npm i
bun run dev      # play in the browser
bun run test     # game rule tests (vitest)
bun run build    # production build
```

The Windows build wraps the production build in Electron (`electron/`), packaged with `@electron/packager`.

## Versioning

v3.0 is the baseline. Every update after it is released as the next v3.x (v3.1, v3.2, …) with a git tag and a GitHub release.

## Changelog

- **v3.0 "Claude Edition"** — turrets replace options; cannon overheat (20 s / 24 s / 2 s); laser and auto ground missiles replaced by a 50-round homing missile system on its own trigger; critical damage state with one-time pilot shout; full boss presentation (calm, warning, boss theme, damage stages, 5-phase death, Enemy Down, victory melody); stage CLEAR fanfare and fly-off.
- **v2.1 and earlier** — see `roadmap.md`.

This project is connected to [Lovable](https://lovable.dev/projects/3224dd86-cf11-4c0e-804b-bab59d41e0f5): pushes to `main` sync back into the Lovable editor.
