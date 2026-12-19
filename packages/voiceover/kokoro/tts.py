"""Read narration on stdin, write 24 kHz PCM to disk and word timings to stdout."""
import json
import sys

import numpy as np
import soundfile as sf
import torch
from kokoro import KPipeline

SAMPLE_RATE = 24000
QUESTION_SEMITONES = 4

pcm, voice = sys.argv[1:]
text = sys.stdin.read()
device = "mps" if torch.backends.mps.is_available() else "cpu"
# Kokoro voice names start with their language: "a" American English, "b" British English.
pipeline = KPipeline(lang_code=voice[0], repo_id="hexgrad/Kokoro-82M", device=device)

# Kokoro 0.9.4 only exposes word timings after synthesis. Keep the matching
# decoder inputs so we can re-voice question chunks without changing durations.
decoder = pipeline.model.decoder
decoder_inputs = []
if "?" in text:
    decoder.register_forward_pre_hook(lambda _, args: decoder_inputs.append(args))


@torch.no_grad()
def inflect(result):
    if not decoder_inputs:
        return result.audio
    features, pitch, noise, style = decoder_inputs.pop()
    if "?" not in result.graphemes:
        return result.audio

    # Lift the final syllables, then release through the punctuation.
    rate = pitch.shape[-1] * SAMPLE_RATE / result.audio.numel()
    sentence_start = 0
    for mark in result.tokens:
        if mark.start_ts is None or mark.text not in (".", "!", "?"):
            continue
        start = max(sentence_start, mark.start_ts - 0.4)
        sentence_start = mark.end_ts
        if mark.text != "?" or start >= mark.start_ts:
            continue
        lo, hi = round(start * rate), min(pitch.shape[-1], round(mark.end_ts * rate))
        peak = start + 0.85 * (mark.start_ts - start)
        lift = np.interp(np.arange(lo, hi) / rate, [start, peak, mark.end_ts], [0, 1, 0])
        pitch[..., lo:hi] *= pitch.new_tensor(2 ** (lift * QUESTION_SEMITONES / 12))
    # Call forward directly so the capture hook doesn't retain this second pass.
    return decoder.forward(features, pitch, noise, style).flatten().cpu()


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
    chunks.append(inflect(result).numpy())
    offset += len(chunks[-1]) / SAMPLE_RATE

sf.write(pcm, np.concatenate(chunks), SAMPLE_RATE, format="RAW", subtype="PCM_16", endian="LITTLE")
json.dump(words, sys.stdout)
