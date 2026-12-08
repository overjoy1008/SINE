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

def comparison_times(events, duration_s):
    usable = [event for event in events if event["time_s"] < duration_s - 0.060]
    strongest = sorted(usable, key=lambda event: -event["strength"])[:6]
    return sorted(event["time_s"] for event in strongest)

def compare_candidate(mix, mix_band, candidate, part, times):
    candidate_band = focus_filter(candidate, part)
    comparisons = [inspect_hit(mix, mix_band, candidate, candidate_band, part, time, imagery=True)
                   for time in times]
    return dict(band_median=summarize(comparisons, "band_waveform_r"),
                wide_median=summarize(comparisons, "wide_attack_r"),
                events=comparisons)

def url_from(output, asset):
    return quote(Path(os.path.relpath(asset, output)).as_posix(), safe="/")

def build(mix_path, predictions_path, inventory_path, out, title, source_label, comparison, live_url):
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
        times = comparison_times(prediction["events"], len(mix) / RATE)
        mix_band = focus_filter(mix, part)
        diagnoses = []
        for entry in prediction["top3"]:
            candidate = shot_mono(originals / entry["path"])
            diagnoses.append(compare_candidate(mix, mix_band, candidate, part, times))
        parts[part] = dict(candidates=candidates, diagnoses=diagnoses, band_hz=BANDS[part],
                           onsets=[e["time_s"] for e in prediction["events"]],
                           onset_candidates=prediction.get("onset_candidates", 0),
                           status=prediction["status"])
    data = dict(title=title, input_name=mix_path.name, source_label=source_label, live_url=live_url,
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
    write_json(out / "review-config.json", dict(
        source=str(mix_path.resolve()), predictions=str(predictions_path.resolve()),
        inventory=str(inventory_path.resolve()),
    ))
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
    cli.add_argument("--live-url")
    args = cli.parse_args()
    build(args.mix, args.predictions, args.inventory, args.out, args.title,
          args.source_label, args.comparison, args.live_url)

if __name__ == "__main__":
    main()
