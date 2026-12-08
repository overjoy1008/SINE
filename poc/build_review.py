"""Build a local listening review from saved predictions and post-search ground truth."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import tempfile

import numpy as np
from scipy.io import wavfile

from audio import (PARTS, RENDER_RATE as RATE, add_at, normalized_shot, read_json,
                   read_wav, stereo, write_json, write_wav)
from listen import LEVELS
from make_demo import make_demo

TRACKS = {
    "holdout": ("holdout", "검증곡", ""),
    "demo": ("demo", "기준곡", ""),
    "excluded": ("demo", "기준곡 · 원본 제외", "-excluded"),
}

def replay(shot, hits, shape):
    result = np.zeros(shape, dtype=np.float32)
    for event in hits:
        add_at(result, round(event["time_s"] * RATE), shot, event["gain"])
    return result

def audio_peaks(audio, bins=480):
    edges = np.linspace(0, len(audio), bins + 1, dtype=int)
    return np.round([np.max(np.abs(audio[a:b])) for a, b in zip(edges[:-1], edges[1:])], 3).tolist()

def backing_only(inventory, truth, shape):
    # Re-render the accompaniment from the library and compensate for mix-wide gain.
    without_drums = dict(inventory, rows=[row for row in inventory["rows"] if row["part"] not in PARTS])
    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        answer = folder / "answer.json"
        make_demo(without_drums, truth["seed"], folder, answer)
        backing_truth = read_json(answer)["accompaniment"]
        if backing_truth:
            scale = truth["accompaniment"][0]["gain"] / backing_truth[0]["gain"]
            return read_wav(folder / "mix.wav", RATE) * scale
    return np.zeros(shape, dtype=np.float32)

def build_track(run, output, inventory, key, track, label, suffix):
    folder = run / track
    mix = read_wav(folder / "mix.wav", RATE)
    truth = read_json(run / "private" / track / "ground_truth.json")
    predictions = read_json(folder / f"predictions{suffix}.json")["parts"]
    evaluations = read_json(folder / f"evaluation{suffix}.json")["parts"]
    assets = output / key
    assets.mkdir(exist_ok=True)
    write_wav(assets / "mix.wav", mix)
    diagnostics, parts, reconstructed = {}, {}, []
    for part, source in truth["parts"].items():
        slug = part.lower()
        path = Path(source["original_path"])
        original = normalized_shot(read_wav(path, RATE))
        truth_stem = replay(stereo(original, source["pan"]), source["hits"], mix.shape)
        write_wav(assets / f"{slug}-truth.wav", truth_stem)
        write_wav(assets / f"{slug}-source.wav", stereo(original) * 0.70)
        prediction = predictions[part]
        top = prediction["top3"][0] if prediction["top3"] else None
        data = dict(filename=source["filename"], truth_id=source["sample_id"],
                    candidates=evaluations[part]["candidate_count"], rank=evaluations[part]["rank"],
                    top=prediction["top3"], timing=evaluations[part]["timing"],
                    actual=[e["time_s"] for e in source["hits"]],
                    found=[e["time_s"] for e in prediction["events"]])
        if top:
            candidate_path = Path(inventory["root"]) / top["path"]
            candidate = normalized_shot(read_wav(candidate_path, RATE))
            candidate_hash = sha256(candidate_path.read_bytes()).hexdigest()
            source_hash = sha256(path.read_bytes()).hexdigest()
            same_bytes = candidate_hash == source_hash
            data.update(same_bytes=same_bytes, found_id=top["sample_id"])
            diagnostics[part] = dict(expected_sha256=source_hash, selected_sha256=candidate_hash,
                                     same_bytes=same_bytes)
            write_wav(assets / f"{slug}-candidate.wav", stereo(candidate) * 0.70)
            events = [dict(time_s=e["time_s"], gain=LEVELS[part] * (0.67 + 0.33 * e["strength"]))
                      for e in prediction["events"]]
            write_wav(assets / f"{slug}-found.wav", replay(stereo(candidate), events, mix.shape))
            reconstructed.append(replay(stereo(candidate, source["pan"]), source["hits"], mix.shape))
        parts[part] = data
    proof = None
    if not suffix and len(reconstructed) == len(parts):
        mix_pcm = wavfile.read(folder / "mix.wav")[1].astype(np.int32)
        backing = backing_only(inventory, truth, mix.shape)
        replay_pcm = np.clip(np.rint((backing + sum(reconstructed)) * 32768), -32768, 32767)
        delta = mix_pcm - replay_pcm
        proof = dict(max_lsb=int(np.max(np.abs(delta))), rms_lsb=float(np.sqrt(np.mean(delta ** 2))))
    write_json(assets / "identity-check.json", dict(parts=diagnostics, mix_rebuild_pcm=proof))
    return dict(key=key, label=label, seed=truth["seed"], bpm=truth["bpm"],
                duration_s=len(mix) / RATE, peaks=audio_peaks(mix), parts=parts, proof=proof)

def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--run", type=Path, required=True)
    cli.add_argument("--out", type=Path, required=True)
    args = cli.parse_args()
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    inventory = read_json(args.run / "library" / "inventory.json")
    tracks = [build_track(args.run, out, inventory, key, *data) for key, data in TRACKS.items()]
    template = (Path(__file__).parent / "web" / "index.html").read_text()
    serialized = json.dumps(tracks, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    (out / "index.html").write_text(template.replace("__SINE_TRACKS__", serialized))
    for track in tracks:
        print(track["label"], {part: p.get("same_bytes") for part, p in track["parts"].items()},
              track["proof"])

if __name__ == "__main__":
    main()
