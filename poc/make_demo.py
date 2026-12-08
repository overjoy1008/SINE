"""Render the seeded eight-bar demo and write its private answer key."""
import argparse
from pathlib import Path

import numpy as np
from scipy import signal

from audio import (RENDER_RATE as RATE, add_at, normalized_shot, onset_index,
                   read_json, read_wav, stereo, write_json, write_wav)

PREFERRED_LOOPS = (
    "OS_RNB_115_C#min_Lust_Keys_1.wav",
    "OS_RNB_115_C#min_Lust_Funk_Bass_1.wav",
)

def accompaniment(rows, rng):
    loops = [r for r in rows if r["part"] == "music_loop" and r["bpm"]
             and 72 <= r["bpm"] <= 140 and r["duration_s"] > 3.5 * 60 / r["bpm"]]
    by_name = {Path(row["path"]).name: row for row in loops}
    preferred = [by_name[name] for name in PREFERRED_LOOPS if name in by_name]
    if preferred:
        return preferred
    return [loops[rng.integers(len(loops))]] if loops else []

def drum_patterns(rng, backbeat):
    kick_choices = [(0, 6, 10), (0, 7, 10, 14), (0, 3, 8, 11), (0, 6, 8, 14)]
    patterns = {"Kick": [], backbeat: [], "Hi-hat": []}
    for bar in range(8):
        kicks = kick_choices[rng.integers(len(kick_choices))]
        backs = [4, 12] if bar < 7 else [4, 12, 15]
        offbeats = rng.choice([1, 3, 5, 7, 9, 11, 13, 15], 2, replace=False)
        hats = sorted(set((0, 2, 6, 8, 10, 14)) | set(offbeats) | ({13, 15} if bar == 7 else set()))
        for part, steps in (("Kick", kicks), (backbeat, backs), ("Hi-hat", hats)):
            for step in steps:
                timing = 0 if part == "Kick" or step % 4 == 0 else rng.uniform(0.001, 0.008)
                velocity = rng.uniform(0.53, 0.74) if step % 2 else rng.uniform(0.79, 1.0)
                patterns[part].append((bar * 16 + int(step), timing, velocity))
    return patterns

def make_demo(inventory, seed, mix_dir, truth_path):
    root = Path(inventory["root"])
    rng = np.random.default_rng(seed)
    rows = inventory["rows"]
    loops = accompaniment(rows, rng)
    bpm = loops[0]["bpm"] if loops else int(rng.integers(96, 117))
    beat = 60 / bpm
    lead_in = 0.095
    mix = np.zeros((round((lead_in + 32 * beat + 0.35) * RATE), 2), np.float32)
    truth = dict(seed=seed, bpm=bpm, meter="4/4", bars=8, sample_rate=RATE,
                 parts={}, accompaniment=[])
    for index, row in enumerate(loops):
        loop = read_wav(root / row["path"], RATE)
        # Use a four- or eight-bar section matched to the loop's own tempo.
        bar_frames = round(4 * beat * RATE)
        bars = min(8, max(1, round(len(loop) / bar_frames)))
        loop = loop[:bars * bar_frames]
        loop = np.pad(loop, ((0, bars * bar_frames - len(loop)), (0, 0)))
        if index == 1:
            loop = loop.copy()
            loop[:bar_frames] *= 0.25
            loop[4 * bar_frames:5 * bar_frames] *= 0.58
        loop = stereo(np.tile(loop, (8 // bars + 1, 1))[:8 * bar_frames])
        loop /= max(np.max(np.abs(loop)), 1e-6)
        loop[-round(0.2 * RATE):] *= np.linspace(1, 0, round(0.2 * RATE))[:, None]
        gain = (0.19, 0.13)[index]
        add_at(mix, round(lead_in * RATE), loop, gain)
        truth["accompaniment"].append(dict(path=str(root / row["path"]), gain=gain))
    if not loops:
        one_shots = [r for r in rows if r["part"] == "music_one_shot"
                     and r["key"] and 0.18 < r["duration_s"] < 2.0]
        if one_shots:
            row = one_shots[rng.integers(len(one_shots))]
            note = normalized_shot(read_wav(root / row["path"], RATE))
            for step, semitones in [(0, 0), (3, 7), (8, 12), (11, 7), (16, 3), (23, 7), (27, 10)]:
                pitched = signal.resample(note, round(len(note) / 2 ** (semitones / 12)))
                for bar in range(0, 8, 2):
                    add_at(mix, round((lead_in + (bar * 16 + step) * beat / 4) * RATE),
                           stereo(pitched, -0.16), 0.13)
            truth["accompaniment"].append(dict(path=str(root / row["path"]), gain=0.13))
    patterns = drum_patterns(rng, inventory["backbeat"])
    levels = {"Kick": 0.82, "Snare": 0.62, "Clap": 0.60, "Hi-hat": 0.29}
    for part, hits in patterns.items():
        pool = [r for r in rows if r["part"] == part]
        if not pool:
            continue
        style_pool = [r for r in pool if r["path"].startswith("Tape & Vinyl Drums/")
                      and 0.07 <= r["duration_s"] <= (0.6 if part == "Hi-hat" else 0.85)
                      and not (part == "Hi-hat" and "open" in r["path"].lower())]
        pool = style_pool or pool
        choice = pool[rng.integers(len(pool))]
        raw = read_wav(root / choice["path"], RATE)
        crop = onset_index(raw)
        pan = 0.24 if part == "Hi-hat" else 0
        shot = stereo(normalized_shot(raw), pan)
        events = []
        for step, timing, velocity in hits:
            start = round((lead_in + step * beat / 4 + timing) * RATE)
            gain = levels[part] * velocity
            add_at(mix, start, shot, gain)
            events.append(dict(time_s=start / RATE, gain=gain))
        truth["parts"][part] = dict(sample_id=choice["sample_id"],
                                   filename=Path(choice["path"]).name,
                                   original_path=str(root / choice["path"]),
                                   aliases=choice["aliases"], trim_s=crop / RATE,
                                   pan=pan, hits=events)
    scale = min(0.91 / max(np.max(np.abs(mix)), 1e-6), 1.0)
    for part in truth["parts"].values():
        for hit in part["hits"]:
            hit["gain"] *= scale
    for backing in truth["accompaniment"]:
        backing["gain"] *= scale
    mix_dir.mkdir(parents=True, exist_ok=True)
    truth_path.parent.mkdir(parents=True, exist_ok=True)
    write_wav(mix_dir / "mix.wav", mix * scale)
    write_json(truth_path, truth)

def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--inventory", required=True, type=Path)
    cli.add_argument("--seed", required=True, type=int)
    cli.add_argument("--mix-dir", required=True, type=Path)
    cli.add_argument("--truth", required=True, type=Path)
    args = cli.parse_args()
    make_demo(read_json(args.inventory), args.seed, args.mix_dir, args.truth)

if __name__ == "__main__":
    main()
