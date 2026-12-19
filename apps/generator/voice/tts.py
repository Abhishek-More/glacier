"""Narrate a script with Kokoro: tts.py script.json out_dir voice -> voice.wav, words.json."""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from kokoro import KPipeline

SAMPLE_RATE = 24000

script_path, out_dir, voice = sys.argv[1:4]
text = " ".join(beat["narration"] for beat in json.loads(Path(script_path).read_text())["beats"])
device = "mps" if torch.backends.mps.is_available() else "cpu"
# Kokoro voice names start with their language: "a" American English, "b" British English.
pipeline = KPipeline(lang_code=voice[0], repo_id="hexgrad/Kokoro-82M", device=device)

chunks, words, offset = [], [], 0.0
for result in pipeline(text, voice=voice, speed=1.1):
    for token in result.tokens or []:
        if token.start_ts is None:
            continue
        if not any(char.isalnum() for char in token.text):
            if words:  # attach punctuation to the word before it
                words[-1]["text"] += token.text
            continue
        words.append({"text": token.text, "start": round(offset + token.start_ts, 3), "end": round(offset + token.end_ts, 3)})
    chunks.append(result.audio.cpu().numpy())
    offset += len(chunks[-1]) / SAMPLE_RATE

out = Path(out_dir)
raw = out / "voice.raw.wav"
sf.write(raw, np.concatenate(chunks), SAMPLE_RATE)
# Kokoro is quiet (about -32 dB mean); bring it to the -14 LUFS that short-form platforms target.
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", str(SAMPLE_RATE), out / "voice.wav"], check=True)
raw.unlink()
(out / "words.json").write_text(json.dumps({"duration": round(offset, 3), "words": words}, indent=2))
