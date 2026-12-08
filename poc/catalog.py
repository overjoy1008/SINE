"""Inspect a WAV library and prepare a self-contained, unlabeled-for-use search catalog."""
import argparse
from collections import Counter
from hashlib import sha256
from pathlib import Path
import re
import wave

import numpy as np

from audio import (PARTS, RATE, TEMPLATE_LENGTH, bandpass, descriptors, frames,
                   normalized_shot, read_json, read_wav, write_json)

ALIASES = {
    "Kick": ("kick", "kicks", "bd"),
    "Snare": ("snare", "snares", "sd"),
    "Clap": ("clap", "claps", "handclap"),
    "Hi-hat": ("hat", "hats", "hihat", "hihats", "hi-hat", "hh"),
}
MUSIC = {"bass", "synth", "keys", "piano", "electric piano", "leads", "arp", "plucks", "sub"}
NON_MUSIC = {"drums", "percussion", "breaks", "vocals", "fx", "combi", "combination"}
DRUM_TERMS = NON_MUSIC | {alias for aliases in ALIASES.values() for alias in aliases}

def classify(path, meta, duration):
    instruments = {s.lower() for s in meta.get("instruments", [])}
    tags = {s.lower() for s in meta.get("tags", [])}
    words = set(re.split(r"[^a-z0-9]+", path.stem.lower()))
    loop = meta.get("sample_type") == "loop" or (
        not meta.get("sample_type") and "loop" in words)
    if loop:
        if (instruments | words) & MUSIC and not (instruments | tags | words) & DRUM_TERMS:
            return "music_loop"
        return None
    if not meta.get("sample_type") and duration > 3:
        return None
    named = {part for part, aliases in ALIASES.items() if words.intersection(aliases)}
    tagged = {
        part for part, aliases in ALIASES.items() if (instruments | tags).intersection(aliases)
    }
    if not named and meta.get("key") and tags.intersection({"chords", "melody", "pads"}):
        return None
    if named and tagged and named.isdisjoint(tagged):
        return None
    selected = tagged & named or tagged or named
    if len(selected) == 1:
        return selected.pop()
    if not selected and (instruments | words) & MUSIC and not instruments & DRUM_TERMS:
        return "music_one_shot"
    return None

def inventory(root, output):
    root, output = Path(root).resolve(), Path(output)
    output.mkdir(parents=True, exist_ok=True)
    paths = sorted(p for p in root.rglob("*") if p.is_file() and p.suffix.lower() == ".wav")
    counts = Counter()
    errors = []
    seen = {}
    rows, feature_rows, templates = [], [], []
    for path in paths:
        relative = path.relative_to(root).as_posix()
        try:
            meta_path = path.with_suffix(".json")
            meta = read_json(meta_path) if meta_path.is_file() else {}
            with wave.open(str(path)) as wav:
                frame_count = wav.getnframes()
                frame_bytes = wav.getnchannels() * wav.getsampwidth()
                wav.setpos(max(0, frame_count - 1))
                if frame_count == 0 or len(wav.readframes(1)) != frame_bytes:
                    raise ValueError("Empty or truncated PCM data")
                duration = frame_count / wav.getframerate()
            counts["readable_wav"] += 1
            part = classify(path, meta, duration)
            if part:
                counts[part] += 1
            if part in {"music_loop", "music_one_shot"}:
                rows.append(dict(part=part, path=relative, bpm=meta.get("bpm"),
                                 key=meta.get("key"), duration_s=duration))
            if part not in PARTS:
                continue
            stereo = normalized_shot(read_wav(path, RATE))
            mono = stereo.mean(axis=1)
            peak = np.max(np.abs(mono))
            if peak < 1e-5:
                raise ValueError("Stereo cancels in the mono analysis")
            mono = mono / peak
            # Hash decoded, level-normalized audio instead of WAV container bytes.
            pcm = np.rint(mono * 8191).astype("<i2")
            pcm = np.trim_zeros(pcm, trim="b")
            sample_id = sha256(pcm.tobytes()).hexdigest()[:24]
            if sample_id in seen:
                seen[sample_id]["aliases"].append(relative)
                continue
            row = dict(sample_id=sample_id, part=part, path=relative, aliases=[],
                       duration_s=duration)
            seen[sample_id] = row
            feature_rows.append(descriptors(mono, [0])[0])
            templates.append(frames(bandpass(mono, part), [0], TEMPLATE_LENGTH)[0])
        except (OSError, ValueError, TypeError, EOFError, wave.Error) as exc:
            errors.append(dict(path=relative, error=str(exc)))
    if not seen:
        raise SystemExit("No usable drum one-shots were found")
    rows = list(seen.values()) + rows
    unique = Counter(row["part"] for row in seen.values())
    if unique["Snare"] == 0:
        # Search chooses Clap when this is the only backbeat category.
        backbeat = "Clap"
    else:
        backbeat = "Snare"
    manifest = dict(root=str(root), wav_files=len(paths), counts=dict(counts),
                    unique_drum_counts={part: unique[part] for part in PARTS},
                    aliases=sum(len(row["aliases"]) for row in seen.values()),
                    errors=errors, backbeat=backbeat, rows=rows)
    write_json(output / "inventory.json", manifest)
    np.savez(output / "catalog.npz", rows=np.asarray([
        [r["sample_id"], r["part"], r["path"]] for r in seen.values()
    ]), features=np.asarray(feature_rows), templates=np.asarray(templates))
    print({k: v for k, v in manifest.items() if k not in {"rows", "errors"}})
    print(f"Inspection or decoding errors: {len(errors)}")

def exclude(source, truth_path, output):
    ids = {part["sample_id"] for part in read_json(truth_path)["parts"].values()}
    with np.load(source, allow_pickle=False) as catalog:
        keep = ~np.isin(catalog["rows"][:, 0], sorted(ids))
        np.savez(output, **{name: catalog[name][keep] for name in catalog.files})
    print(f"Excluded {np.count_nonzero(~keep)} audio groups")

def main():
    cli = argparse.ArgumentParser(description=__doc__)
    sub = cli.add_subparsers(dest="command", required=True)
    build = sub.add_parser("build")
    build.add_argument("--samples", required=True)
    build.add_argument("--out", required=True)
    remove = sub.add_parser("exclude")
    remove.add_argument("--catalog", required=True)
    remove.add_argument("--truth", required=True)
    remove.add_argument("--out", required=True)
    args = cli.parse_args()
    if args.command == "build":
        inventory(args.samples, args.out)
    else:
        exclude(args.catalog, args.truth, args.out)

if __name__ == "__main__":
    main()
