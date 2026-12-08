# Voiceover

A voiceover speaks one line per scene, with its words as captions.

## Provider

Use the first one available, or go straight to Kokoro for `--voiceover=local`:

1. **ElevenLabs connector**: an MCP server with ElevenLabs speech-generation and voice-search tools. Follow its own voiceover guide when it offers one, except that you pick each line's take yourself and the user can swap any at review. It makes two takes per line by default and its generations spend the user's credits, so when it can price a run, give the cost of every take of the whole script in the outline. Its run status gives each take's audio URL and word timings: download the audio, and keep the timings for the captions. A free plan caps generations per minute, so generate a few lines at a time, and after a refusal wait a minute before the rest.
2. **ElevenLabs API**: `ELEVENLABS_API_KEY` in the environment. List voices with `GET https://api.elevenlabs.io/v1/voices`, then send each line as `POST https://api.elevenlabs.io/v1/text-to-speech/<voice_id>` with an `xi-api-key` header and a `{"text": "..."}` body; the response is MP3 audio.
3. **Kokoro**, run locally in Node with `kokoro-js`. Its first run downloads an 89 MB model. Point the cache of transformers.js, which `kokoro-js` installs, at a folder outside the project, so later projects reuse the model; `kokoro-js`'s own `env` export has no cache setting.

   ```js
   import { homedir } from "node:os";
   import { join } from "node:path";
   import { env } from "@huggingface/transformers";
   import { KokoroTTS } from "kokoro-js";

   env.cacheDir = join(homedir(), ".cache", "kokoro-js");

   const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
     dtype: "q8",
     device: "cpu",
   });
   const audio = await tts.generate(line, { voice: "af_heart" });
   audio.save("public/voiceover/01-title.wav");
   ```

   `tts.list_voices()` lists the voices.

When none works, narrate with on-screen text and tell the user why the voiceover fell back.

## Script

Write each line to be heard: short sentences, contractions, and every abbreviation or identifier spelled the way it is said. Use one clear, neutral voice for the whole video, and name it in the outline.

## Audio

Generate one file per scene's line into the project's `public/` folder. When a provider gives no way to get the audio file, move to the next one.

Each scene lasts as long as its line plus a short tail. Measure the files per the `remotion-multimedia` skill. When a line over a take runs past its footage, shorten the line or hold the take's last frame.

## Captions

Build the captions as Remotion `Caption` data per `/remotion-captions`: from the provider's word timings when it gives them, else by transcribing each line's audio, else by timing each sentence across its line. Offset each line's times by its scene's start in the video.

By default they ship as a subtitle track that viewers turn on or off. Render the video to a working file, write the captions to SRT with `serializeSrt` from `@remotion/captions`, grouped a few words to a cue, then add the track without re-encoding:

```bash
ffmpeg -i render.mp4 -i explainer.srt -map 0 -map 1 -c copy -c:s mov_text -metadata:s:s:0 language=eng explainer.mp4
```

Keep the `.srt` beside the video for sites that ignore the track but take an upload, such as YouTube.

With `--burn-captions`, render them into the composition instead, clear of the callouts.
