# Voiceover

A voiceover speaks one line per scene, with the words burned in as captions.

## Provider

Use the first one available, or go straight to Kokoro for `--voiceover=local`:

1. **ElevenLabs connector**: an MCP server with ElevenLabs speech-generation and voice-search tools. Follow its own voiceover guide when it offers one. Its generations spend the user's credits, so when it can price a run, give the cost for the whole script in the outline.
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

Generate one file per scene's line into the project's `public/` folder. When the connector gives no way to save a file there, move to the next provider.

Each scene lasts as long as its line plus a short tail. Measure the files per the `remotion-multimedia` skill. When a line over a take runs past its footage, shorten the line or hold the take's last frame.

## Captions

Burn the captions in per `/remotion-captions`: transcribe each line's audio for word timings, or, when transcription isn't set up, time each sentence across its line. Keep them clear of the callouts.
