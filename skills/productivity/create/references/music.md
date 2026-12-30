# Music

## Loops, beds and game music with Strudel

Write the piece as [Strudel](https://strudel.cc/learn) code, starting from [`example.js`](../assets/music/example.js), and render it:

```bash
<this skill>/assets/music/render.mjs piece.js piece.wav
```

The first line sets the length: `// cps=0.37 cycles=12` plays 12 bars at 0.37 bars a second, which is 32 seconds. In 4/4, `cps` is the tempo ÷ 240.

It prints the problems it finds, such as a misspelled instrument or a sample that didn't download. Strudel leaves those notes out and carries on, so render again until it finds none.

Build the piece from:

- **Synths**: `sine`, `triangle`, `square`, `sawtooth`, `white`, `pink`, and `sbd` for a kick.
- **Recorded instruments** from [VCSL](https://github.com/sgossner/VCSL), which are public domain. These are in tune: `steinway`, `fmpiano`, `vibraphone_soft`, `folkharp`, `organ_8inch`, `pipeorgan_quiet`, `sax`, `recorder_alto_sus`, `super64` (a harmonica) and `ocarina`. Avoid the kalimbas, `wineglass` and `tubularbells`, which are up to a quarter-tone out.
- **Drums** from the same set: `bassdrum1`, `snare_rim`, `hihat`, `shaker_small`, `clap`, `cajon`, `tambourine`.

You can't hear the result, so lean on what is known to work:

- Name the chords once and take every part from them, with `chord(chords).voicing()` and `n("0 2 4").set(chord(chords)).voicing()`.
- Most recorded instruments sound an octave above the note you write, so write their parts an octave lower. `steinway` and `fmpiano` sound as written.
- Keep bass notes at `c2` or above, because laptop and phone speakers lose anything lower.
- Give the piece a shape with `arrange`: start thin, add parts, then drop them again. Use whole multiples of the chord loop.
- The WAV stops exactly on the last bar, so it loops cleanly. When the piece should end instead, add `[1, silence]` to `arrange` and one to `cycles`, so the last notes can ring out.

## Mixing a bed under speech

```bash
ffmpeg -i video.mp4 -i bed.wav -filter_complex "[0:a]aresample=48000,asplit=2[voice][key];[1:a]volume=-8dB,afade=t=in:d=1.5[bed];[bed][key]sidechaincompress=threshold=0.03:ratio=4:attack=80:release=700[ducked];[voice][ducked]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.9:level=false[a]" -map 0:v -map "[a]" -map 0:s? -c:v copy -c:s copy -c:a aac -b:a 192k out.mp4
```

- Set `volume` so the bed measures about -26 LUFS before it ducks. Under speech at -16 LUFS or louder, it then stays out of the way.
- Render the bed as long as the video, and add `afade=t=out:st=<start>:d=3` after the first fade.
- Expect the overall loudness to read slightly lower than the speech alone: the meter skips silent pauses, and now they have music in them.
