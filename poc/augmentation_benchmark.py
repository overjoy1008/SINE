"""Benchmark the blind search on controlled one-shot edits and drum layers."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from dataclasses import asdict, dataclass
from hashlib import sha256
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from scipy.io import wavfile

from audio import PARTS, RENDER_RATE as RATE, add_at, normalized_shot, read_json, read_wav
from audio import stereo, write_json, write_wav
from build_review import backing_only
from evaluate import evaluate
from make_demo import make_demo


@dataclass(frozen=True)
class Variant:
    name: str
    label: str
    trim_attack_ms: int = 0
    keep_tail_fraction: float = 1.0
    time_ratio: float = 1.0
    semitones: int = 0
    clap_db: int | None = None
    clap_delay_ms: int = 0


VARIANTS = (
    Variant("clean", "대조군"),
    Variant("trim-attack", "어택 8 ms 트리밍", trim_attack_ms=8),
    Variant("trim-tail", "꼬리 40% 트리밍", keep_tail_fraction=0.6),
    Variant("stretch", "길이 125%, 피치 유지", time_ratio=1.25),
    Variant("compress", "길이 80%, 피치 유지", time_ratio=0.8),
    Variant("transpose-up", "+3 반음, 길이 유지", semitones=3),
    Variant("transpose-down", "−3 반음, 길이 유지", semitones=-3),
    Variant("layer-unison", "스네어 + 클랩 0 dB, 동시", clap_db=0),
    Variant("layer-quiet", "스네어 + 클랩 −12 dB, 7 ms 지연", clap_db=-12, clap_delay_ms=7),
    Variant("compound", "꼬리 40% 트리밍 + 길이 115% +3 반음 + 레이어 −6 dB",
            keep_tail_fraction=0.6, time_ratio=1.15, semitones=3, clap_db=-6),
)


def transform(shot, variant, rubberband, directory):
    cutoff = min(round(variant.trim_attack_ms * RATE / 1000), len(shot) // 5)
    length = max(cutoff + 1, round(len(shot) * variant.keep_tail_fraction))
    edited = shot[cutoff:length].copy()
    if cutoff:
        fade = min(len(edited), round(RATE * 0.0015))
        edited[:fade] *= np.linspace(0, 1, fade)[:, None]
    if length < len(shot):
        fade = min(len(edited), round(RATE * 0.004))
        edited[-fade:] *= np.linspace(1, 0, fade)[:, None]
    if variant.time_ratio != 1 or variant.semitones:
        source = directory / "source.wav"
        result = directory / "edited.wav"
        wavfile.write(source, RATE, edited.astype(np.float32))
        subprocess.run(
            [rubberband, "--quiet", "-3", "--time", str(variant.time_ratio),
             "--pitch", str(variant.semitones), str(source), str(result)],
            check=True, capture_output=True, text=True,
        )
        edited = read_wav(result, RATE)
    edited = normalized_shot(edited)
    return edited, dict(frames_before=len(shot), frames_after=len(edited), trimmed_attack_frames=cutoff)


def pack_groups(inventory):
    packs = {}
    for row in inventory["rows"]:
        if row["part"] in PARTS and 0.085 <= row["duration_s"] <= 0.8:
            pack = Path(row["path"]).parts[0]
            packs.setdefault(pack, []).append(row)
    return {pack: rows for pack, rows in packs.items() if {r["part"] for r in rows} == set(PARTS)}


def make_reference(inventory, pack_rows, seed, directory):
    subset = dict(inventory, backbeat="Snare", rows=pack_rows + [
        row for row in inventory["rows"] if row["part"] not in PARTS
    ])
    answer = directory / "reference-truth.json"
    make_demo(subset, seed, directory, answer)
    truth = read_json(answer)
    bar_end = 0.095 + 16 * 60 / truth["bpm"]
    frames = round((bar_end + 0.32) * RATE)
    for part in truth["parts"].values():
        part["hits"] = [event for event in part["hits"] if event["time_s"] < bar_end]
    track = read_wav(directory / "mix.wav", RATE)[:frames]
    backing = backing_only(inventory, truth, track.shape)[:frames]
    clap_pool = [row for row in pack_rows if row["part"] == "Clap"]
    clap = clap_pool[np.random.default_rng(seed + 19).integers(len(clap_pool))]
    return backing, truth, clap


def attack_rms(audio):
    stop = round(0.12 * RATE)
    return float(np.sqrt(np.sum(audio[:stop] ** 2) / (stop * audio.shape[1])))


def render_variant(backing, reference, clap, inventory, variant, directory, rubberband, scratch):
    truth = deepcopy(reference)
    truth.update(variant=asdict(variant), bars=4)
    parts = truth["parts"]
    if variant.clap_db is not None:
        path = Path(inventory["root"]) / clap["path"]
        parts["Clap"] = dict(
            sample_id=clap["sample_id"], filename=path.name, original_path=str(path), pan=0, hits=[],
        )
    shots = {}
    for part, row in parts.items():
        original = normalized_shot(read_wav(row["original_path"], RATE))
        edited, details = transform(original, variant, rubberband, scratch)
        row["transform"] = details
        shots[part] = stereo(edited, row["pan"])
    if variant.clap_db is not None:
        ratio = 10 ** (variant.clap_db / 20) * attack_rms(shots["Snare"]) / attack_rms(shots["Clap"])
        delay = variant.clap_delay_ms / 1000
        parts["Clap"]["hits"] = [
            dict(time_s=event["time_s"] + delay, gain=event["gain"] * ratio,
                 layer_id=f"backbeat-{i}")
            for i, event in enumerate(parts["Snare"]["hits"])
        ]
        for i, event in enumerate(parts["Snare"]["hits"]):
            event["layer_id"] = f"backbeat-{i}"
    mix = backing.copy()
    for part, row in parts.items():
        for event in row["hits"]:
            add_at(mix, round(event["time_s"] * RATE), shots[part], event["gain"])
    scale = min(1.0, 0.91 / max(1e-6, float(np.abs(mix).max())))
    for row in list(parts.values()) + truth["accompaniment"]:
        if "hits" in row:
            for event in row["hits"]:
                event["gain"] *= scale
        else:
            row["gain"] *= scale
    directory.mkdir(parents=True, exist_ok=True)
    write_wav(directory / "mix.wav", mix * scale)
    return truth


def run_seed(seed, pack, pack_rows, inventory, catalog, output, rubberband, variants):
    search = Path(__file__).resolve().with_name("search-blind")
    rows = []
    with tempfile.TemporaryDirectory(prefix="sine-augmentation-") as temp:
        scratch = Path(temp)
        backing, reference, clap = make_reference(inventory, pack_rows, seed, scratch)
        for variant in variants:
            folder = output / variant.name / str(seed)
            truth_dir = output / "private" / variant.name / str(seed)
            truth = render_variant(backing, reference, clap, inventory, variant, folder, rubberband, scratch)
            truth_dir.mkdir(parents=True, exist_ok=True)
            write_json(truth_dir / "ground_truth.json", truth)
            subprocess.run([search, folder / "mix.wav", catalog, folder / "predictions.json"],
                           check=True, capture_output=True, text=True)
            result = evaluate(read_json(folder / "predictions.json"), truth, excluded=False)
            write_json(folder / "evaluation.json", result)
            rows.append(dict(seed=seed, pack=pack, variant=variant.name, parts={
                part: dict(rank=data["rank"], timing=data["timing"], sample_id=data["sample_id"],
                           filename=data["filename"])
                for part, data in result["parts"].items()
            }))
    print(f"Completed seed {seed} · {pack}", flush=True)
    return rows


def fraction(parts, k):
    ranks = [row["rank"] for row in parts]
    return f"{sum(rank is not None and rank <= k for rank in ranks)}/{len(ranks)}"


def summary(rows, variants, counts, output):
    lines = [
        "# 드럼 원샷 변형과 레이어링 벤치마크", "",
        "| 조건 | 전체 Top 1 | 전체 Top 3 | 킥 Top 3 | 스네어 Top 3 | 하이햇 Top 3 | 클랩 Top 3 | 스네어·클랩 둘 다 Top 3 |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for variant in variants:
        trials = [row["parts"] for row in rows if row["variant"] == variant.name]
        flat = [part for trial in trials for part in trial.values()]
        cells = [fraction(flat, 1), fraction(flat, 3)]
        for part in ("Kick", "Snare", "Hi-hat", "Clap"):
            inputs = [trial[part] for trial in trials if part in trial]
            cells.append(fraction(inputs, 3) if inputs else "—")
        if variant.clap_db is not None:
            pairs = [all(trial[part]["rank"] in (1, 2, 3) for part in ("Snare", "Clap"))
                     for trial in trials]
            cells.append(f"{sum(pairs)}/{len(pairs)}")
        else:
            cells.append("—")
        lines.append("| " + " | ".join([variant.label, *cells]) + " |")
    lines += [
        "", "Top 3는 곡·파트마다 실제 원샷이 상위 세 후보에 있던 횟수입니다. 두 레이어가 모두 맞아야 쌍 성공으로 집계합니다.",
        f"조건당 {len({row['seed'] for row in rows})}개 서로 다른 샘플 팩을 사용했습니다. 고유 후보 수는 "
        + ", ".join(f"{part} {counts[part]:,}개" for part in PARTS) + "입니다.",
        "같은 시드의 조건들은 같은 편곡·원샷에서 파생되었습니다. 이 소규모 기준 실험은 95% 달성 여부에 대한 통계적 검증을 대신하지 않습니다.",
        "원본 포함 평가이므로 원본 미포함 오탐률은 이 표의 범위 밖입니다.", "",
    ]
    result = "\n".join(lines)
    (output / "summary.md").write_text(result)
    return result


def digest(path):
    with path.open("rb") as source:
        return sha256(source.read()).hexdigest()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--inventory", type=Path, required=True)
    cli.add_argument("--catalog", type=Path, required=True)
    cli.add_argument("--out", type=Path, required=True)
    cli.add_argument("--rubberband", required=True)
    cli.add_argument("--seeds", type=int, nargs="+", default=list(range(1201, 1209)))
    cli.add_argument("--jobs", type=int, default=3)
    cli.add_argument("--variant", choices=[option.name for option in VARIANTS], action="append")
    args = cli.parse_args()
    if args.jobs < 1 or len(set(args.seeds)) != len(args.seeds):
        cli.error("Use unique seeds and a positive job count")
    catalog = args.catalog.resolve()
    inventory = read_json(args.inventory)
    groups = pack_groups(inventory)
    if len(groups) < len(args.seeds):
        cli.error(f"Only {len(groups)} packs have all four drum parts")
    variants = [v for v in VARIANTS if args.variant is None or v.name in args.variant]
    packs = np.random.default_rng(1200).permutation(sorted(groups))[:len(args.seeds)].tolist()
    args.out.mkdir(parents=True, exist_ok=True)
    write_json(args.out / "protocol.json", dict(
        seeds=args.seeds, packs=packs, variants=[asdict(v) for v in variants],
        search_sha256=digest(Path(__file__).with_name("search.py")),
        audio_sha256=digest(Path(__file__).with_name("audio.py")),
        catalog_sha256=digest(catalog), ranking_target_top3=0.95,
    ))
    with ThreadPoolExecutor(max_workers=args.jobs) as executor:
        runs = [executor.submit(run_seed, seed, pack, groups[pack], inventory, catalog,
                               args.out, args.rubberband, variants)
                for seed, pack in zip(args.seeds, packs)]
        rows = [row for run in runs for row in run.result()]
    write_json(args.out / "results.json", rows)
    print(summary(rows, variants, inventory["unique_drum_counts"], args.out))


if __name__ == "__main__":
    main()
