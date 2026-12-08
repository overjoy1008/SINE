"""Render A = mix excerpt and B = a top candidate played at predicted onsets."""
import argparse
from pathlib import Path

import numpy as np

from audio import (RENDER_RATE as RATE, add_at, normalized_shot, read_json, read_wav,
                   stereo, write_json, write_wav)

LEVELS = {"Kick": 0.62, "Snare": 0.49, "Clap": 0.49, "Hi-hat": 0.27}

def compare(mix_path, predictions, samples, output, parts, start, duration):
    mix = stereo(read_wav(mix_path, RATE))
    begin = round(start * RATE)
    excerpt = mix[begin:begin + round(duration * RATE)]
    if not len(excerpt):
        raise ValueError("Listening window is outside the mix")
    output.mkdir(parents=True, exist_ok=True)
    write_wav(output / "a-mix.wav", excerpt)
    entries = {}
    for part in parts:
        predicted = predictions["parts"][part]
        if not predicted["top3"]:
            entries[part] = dict(status=predicted["status"])
            continue
        candidate = predicted["top3"][0]
        shot = stereo(normalized_shot(read_wav(samples / candidate["path"], RATE)))
        rendered = np.zeros_like(excerpt)
        count = 0
        for event in predicted["events"]:
            offset = round(event["time_s"] * RATE) - begin
            if offset >= len(excerpt) or offset + len(shot) <= 0:
                continue
            count += 1
            gain = LEVELS[part] * (0.67 + 0.33 * event["strength"])
            add_at(rendered, max(offset, 0), shot[max(0, -offset):], gain)
        slug = part.lower()
        write_wav(output / f"{slug}-b.wav", rendered)
        gap = np.zeros((round(0.5 * RATE), 2))
        write_wav(output / f"{slug}-ab.wav", np.concatenate((excerpt, gap, rendered)))
        entries[part] = dict(status="rendered" if count else "no_events_in_excerpt",
                             filename=candidate["filename"], placed_hits=count)
    write_json(output / "listening.json", dict(
        mix_start_s=begin / RATE, excerpt_duration_s=len(excerpt) / RATE, gap_s=0.5, parts=entries))

def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--mix", required=True)
    cli.add_argument("--predictions", required=True)
    cli.add_argument("--samples", required=True, type=Path)
    cli.add_argument("--out", required=True, type=Path)
    cli.add_argument("--parts", nargs="+", choices=LEVELS, default=["Kick", "Snare", "Hi-hat"])
    cli.add_argument("--start", type=float, default=0)
    cli.add_argument("--duration", type=float, default=4.5)
    args = cli.parse_args()
    if args.start < 0 or args.duration <= 0:
        cli.error("Start must be nonnegative and duration must be positive")
    compare(args.mix, read_json(args.predictions), args.samples, args.out,
            args.parts, args.start, args.duration)

if __name__ == "__main__":
    main()
