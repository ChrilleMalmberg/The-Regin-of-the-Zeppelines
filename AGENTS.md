<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Desktop build
- Windows desktop build lives in electron/ (main.cjs serves dist over 127.0.0.1); package with @electron/packager, not electron-builder (7zip fails in sandbox).
- Game rules (ships, difficulties, stages) live as pure data in src/game/config.ts with tests in src/test/game-config.test.ts, so balance changes stay testable.
- Game engine is plain canvas + WebAudio FM synth in src/game/engine.ts with a fixed 480x270 simulation and 960x540 rendering resolution; no game libraries, and the pixel font is bundled in public/fonts so the desktop build works offline.

- Detailed craft sprites and rendering palettes live in src/game/visuals.ts and are cached on a doubled pixel grid; resolution changes never alter simulation coordinates, collisions or weapon balance.

- Audio is isolated in src/game/audio.ts; browser-only initialization, cached four-operator FM buffers and embedded Sega ADPCM source data keep the Windows game offline and avoid oscillator buildup. Original score data and decoder live in audio-score.ts with regression tests; do not copy the kit’s demonstration songs.
- Weapon/impact profiles and deterministic PCM synthesis live in audio-effects.ts with energy/decay tests; cache these separately from music so effect changes cannot alter compositions.
- Secondary targeting, cover collisions, capsule probability and halfway encounter rules live in combat.ts with concrete regression tests so combat balancing stays independent of drawing.
- Pilot radio clips are bundled locally for offline play; voice line names and nation mappings live in voices.ts, with British, Texan and German variants selected by ship. Music, effects and voice use separate gain buses with persisted player settings, and the sung title anthem is a bundled PCM track with an FM fallback.
- Stage obstacle layouts and landmark collision profiles stay in combat.ts with tests, so visible mountain corridors and destructible landmarks use the same rules as gameplay.

- Stage music is chosen through stageSong() in config.ts (title song keeps slot 4, Warsaw is slot 5, Hiroshima slot 6 is a faster arrangement of the title song), so adding stages never shifts the title track.
- Ship movement eases velocity toward input (MOVE_EASE in engine.ts) for a slight softness; keep it high so arcade control stays tight.
- The game boots into a skippable "opening" state (OPENING_LEN frames) before the title; the title plays the instrumental FM march (TITLE_VOCALS=false in audio.ts disables the sung PCM anthem).
- Power bar order is SPEED, MISSILE, DOUBLE, CANNON, TURRET, SHIELD (SLOTS in engine.ts). MISSILE unlocks/refills the 50-round homing rack (lost on death with the other powers), DOUBLE is a permanent fire-rate boost, CANNON fires 3x heavy shells, TURRET has 3 levels (top gun, bottom gun, double rate), SHIELD takes 3 hits.
- v3.1 rules (fireCooldown/fireRateMultiplier, rapid fire, shieldHit, SHAKE, combos, rearAttackPoints, launchStyle, INTRO_LEN) live in config.ts with tests in src/test/game-v31.test.ts; impactSize is in combat.ts. Mission intros run in the "intro" state via updateIntro/drawLaunch/drawIntroOverlay in engine.ts.

- v3.0 rules (turrets, cannon heat, critical state, boss phase timeline) are pure data/functions in config.ts, tested in src/test/game-v30.test.ts. The engine only runs the boss timeline frame by frame (no setTimeout), so pausing freezes it.
- Music fades go through GameAudio's songBus; the stage-clear jingle bypasses it on the music bus. The boss theme is SCORES[7] (BOSS_SONG).
- New voice clips (turret, kurwa, enemydown) were made with Piper TTS (en_GB alan, en_US ryan, de_DE thorsten_emotional, pl_PL darkman) plus an ffmpeg radio chain, 16 kHz mono like the others.
- Patch 2: missiles are one system (bullet kind "homing", MISSILE_MAX in combat.ts, missileShot in config.ts), fired only by the "secondary" input. Boss death is death1 (slow motion via deathTimeScale) -> death2 -> death3; boss damage visuals key off bossDamageLevel and fixed hull spots (hullPoint/HULL_SPOTS) in engine.ts.

## Versioning
- v3.0 is the baseline. Every update after it is the next minor version: v3.1, v3.2, ... Bump GAME_VERSION in src/game/config.ts, the page title in src/routes/index.tsx and electron/package.json, add a line to roadmap.md and the README changelog, then tag the commit (v3.x) and publish a GitHub release with the Windows zip.
