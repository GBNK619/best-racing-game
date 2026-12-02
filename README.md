# APEX DRIFT: Neon Grand Prix

[![Best Racing Game](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/c/best-racing-game-20261202-2000?ref=7f0qee22)
[![Rank](https://make.fun/badge/best-racing-game-20261202-2000/GBNK619/best-racing-game/rank.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![Reward](https://make.fun/badge/best-racing-game-20261202-2000/GBNK619/best-racing-game/reward.svg)](https://make.fun/c/best-racing-game-20261202-2000)

A top-down arcade racer for the [Best Racing Game](https://make.fun/c/best-racing-game-20261202-2000) bounty on make.fun. One neon circuit, three laps against the clock, three AI rivals, and a drift button that actually matters.

## How to play

Open `game/index.html` in a desktop browser, or serve `game/` with any static server. No build step, no network requests, no files outside `game/`.

- Arrows or WASD: drive
- SPACE (hold): drift, tighter corners, small speed boost on exit
- R: race again
- M: mute

## The race

Three laps of a neon loop with a long start straight, a sweeping right hander, a tight hairpin, and S-curves across the top. Checkpoints around the loop must be passed in order before a lap counts. You start at the back of a four car grid and chase Nova (cyan), Vex (magenta), and Jolt (lime). The HUD shows LAP, TIME, SPEED, and POSITION in digits built to read at thumbnail size.

Engine hum and drift noise are synthesised live with WebAudio, so the game ships no audio files. Skid marks, sparks, and screen shake make a scrape read without sound.
