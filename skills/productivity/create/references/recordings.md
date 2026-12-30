# Recordings

## Terminal with VHS

```
Output piece.gif
Output piece.mp4
Set FontFamily "JetBrains Mono"
Set FontSize 22
Set Width 1200
Set Height 600
Type "echo hello"
Enter
Sleep 1s
```

```bash
vhs piece.tape
```

- It needs `ttyd` and `ffmpeg` on the `PATH`. Without an install: `mise x vhs ttyd -- vhs piece.tape`.
- Put setup between `Hide` and `Show`, and end on a `Sleep` long enough to read the last output.
- The commands really run, so use a scratch directory and data you can show.

## Captions with WhisperX

```bash
uvx --python 3.13 whisperx speech.wav --model small.en --language en --device cuda --compute_type float16 --output_dir out --output_format all
```

- On a machine without an NVIDIA GPU, use `--device cpu --compute_type int8`.
- The JSON has a start and end for every word, and the SRT is ready to ship.
- It misspells names. When you have the script, keep its words and take only the timings.
- ElevenLabs returns word timings with its audio, so use those instead.
