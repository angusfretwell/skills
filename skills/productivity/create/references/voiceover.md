# Voiceover

## A script read aloud with Drama3-small

```bash
<this skill>/assets/voice/narrate.sh script.txt voiceover.wav
```

The default voice is an Australian woman. The WAV is mono, 48 kHz and levelled to -16 LUFS.

- It needs an NVIDIA card with 10.8 GB free, plus `uv`, `jq` and `ffmpeg`. When the card is busy it waits 10 minutes, then fails and names what is using it. `NARRATE_WAIT` sets the wait in seconds.
- The first run downloads about 12 GB to `~/.cache/create-voice`.
- An RTX 3060 took 2 minutes to make a voiceover of 4.
- The [Fish Audio licence](https://huggingface.co/pentacoxian-dev/drama3-small-GGUF) on the model isn't open source. Personal use is fine. Read it before any work for a company.

## The script

- Put a blank line between paragraphs. Each paragraph is read on its own, with a short pause after it.
- Write only what should be heard, without headings or Markdown.
- Steer the delivery with a tag in square brackets, such as `[warmly]`, `[sighs]` or `[whispering]`. Tags aren't read aloud.

## Check the words

Sometimes the model runs on past the end of its text. The command retries a paragraph that comes out too long, and prints `Check paragraph` when three takes all do. It can't tell whether the words are right, so transcribe every voiceover with [WhisperX](recordings.md#captions-with-whisperx) and compare the transcript with the script.

- Numbers and words that sound alike differ harmlessly: `fourteenth` comes back as `14th`, and `sync` as `sink`. Whispered lines are often misheard.
- When a line is missing or wrong, reword that paragraph and run it again. The same script always gets the same takes.

The transcript doesn't cover the accent, tone or pronunciation, so tell the user that nobody has listened to it.

## Another voice

```bash
<this skill>/assets/voice/narrate.sh script.txt voiceover.wav voice.wav
```

Give it 10 to 15 seconds of one person speaking, with no music or noise, and the exact words in a `voice.txt` beside it. Use only a clip of someone who agreed to it, or one whose licence allows it.

The clip sets the accent. The default joins three recordings by one anonymous volunteer from Mozilla Common Voice 22.0 (CC0). Mozilla forbids trying to identify them.
