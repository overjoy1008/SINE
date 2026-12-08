"""Build a static blind-search review with per-onset signal comparisons."""
import argparse
import json
import os
from pathlib import Path
from urllib.parse import quote

import numpy as np

from audio import BANDS, PARTS, RENDER_RATE as RATE, read_json, read_wav, write_json, write_wav
from build_review import audio_peaks
from similarity import focus_filter, inspect_hit, shot_mono

def summarize(events, field):
    values = [abs(event[field]) for event in events if event[field] is not None]
    return round(float(np.median(values)), 4) if values else None

def url_from(output, asset):
    return quote(Path(os.path.relpath(asset, output)).as_posix(), safe="/")

def build(mix_path, predictions_path, inventory_path, out, title, source_label, comparison):
    out.mkdir(parents=True, exist_ok=True)
    catalog = read_json(inventory_path)
    originals = Path(catalog["root"])
    names = {row["sample_id"]: row["path"] for row in catalog["rows"] if "sample_id" in row}
    audio = read_wav(mix_path, RATE)
    mix = audio.mean(axis=1).astype(np.float64)
    write_wav(out / "mix.wav", audio)
    predictions = read_json(predictions_path)["parts"]
    parts = {}
    for part in PARTS:
        prediction = predictions[part]
        top = {entry["sample_id"]: entry for entry in prediction["top3"]}
        candidates = []
        for sample_id in prediction["ranking_ids"]:
            path = originals / names[sample_id]
            candidates.append([path.name, url_from(out, path), top.get(sample_id, {}).get("score")])
        best_events = sorted(prediction["events"], key=lambda e: -e["strength"])[:6]
        times = sorted(e["time_s"] for e in best_events if e["time_s"] < len(mix) / RATE - 0.060)
        mix_band = focus_filter(mix, part)
        diagnoses = []
        for entry in prediction["top3"]:
            candidate = shot_mono(originals / entry["path"])
            candidate_band = focus_filter(candidate, part)
            comparisons = [inspect_hit(mix, mix_band, candidate, candidate_band, part, t, imagery=True)
                           for t in times]
            diagnoses.append(dict(band_median=summarize(comparisons, "band_waveform_r"),
                                  wide_median=summarize(comparisons, "wide_attack_r"),
                                  events=comparisons))
        parts[part] = dict(candidates=candidates, diagnoses=diagnoses, band_hz=BANDS[part],
                           onsets=[e["time_s"] for e in prediction["events"]],
                           onset_candidates=prediction.get("onset_candidates", 0),
                           status=prediction["status"])
    data = dict(title=title, input_name=mix_path.name, source_label=source_label,
                comparison_url=url_from(out, comparison) if comparison else None,
                duration_s=len(mix) / RATE, peaks=audio_peaks(audio), parts=parts)
    write_json(out / "signal-analysis.json", {
        "input_name": mix_path.name, "duration_s": data["duration_s"],
        "ranking": "Saved blind search, lower score is better",
        "measurements": {part: {k: v for k, v in row.items() if k != "candidates"}
                         for part, row in parts.items()},
    })
    template = (Path(__file__).parent / "web" / "mir.html").read_text()
    serialized = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    page = template.replace("__SINE_PREDICTIONS_URL__", url_from(out, predictions_path))
    (out / "index.html").write_text(page.replace("__SINE_MIR__", serialized))
    for part, row in parts.items():
        if row["diagnoses"]:
            first = row["diagnoses"][0]
            print(part, row["candidates"][0][0], len(row["candidates"]),
                  first["band_median"], first["wide_median"])

def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--mix", required=True, type=Path)
    cli.add_argument("--predictions", required=True, type=Path)
    cli.add_argument("--inventory", required=True, type=Path)
    cli.add_argument("--out", required=True, type=Path)
    cli.add_argument("--title", default="Heads Up")
    cli.add_argument("--source-label", default="원곡 믹스")
    cli.add_argument("--comparison", type=Path)
    args = cli.parse_args()
    build(args.mix, args.predictions, args.inventory, args.out, args.title,
          args.source_label, args.comparison)

if __name__ == "__main__":
    main()
