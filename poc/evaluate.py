"""Score saved predictions against the answer key after blind search."""
import argparse
from pathlib import Path

from audio import PARTS, read_json, write_json

def compare_events(predicted, expected, tolerance=0.030):
    truth_times = sorted(event["time_s"] for event in expected)
    search_times = sorted(event["time_s"] for event in predicted)
    i = j = matched = 0
    while i < len(truth_times) and j < len(search_times):
        delta = search_times[j] - truth_times[i]
        if abs(delta) <= tolerance:
            matched += 1
            i += 1
            j += 1
        elif delta < 0:
            j += 1
        else:
            i += 1
    return dict(matched=matched, expected=len(truth_times), detected=len(search_times),
                tolerance_s=tolerance)

def evaluate(predictions, truth, excluded):
    result = {}
    for part in PARTS:
        if part not in truth["parts"]:
            continue
        source = truth["parts"][part]
        prediction = predictions["parts"][part]
        ids = prediction["ranking_ids"]
        sample_id = source["sample_id"]
        if excluded and sample_id in ids:
            raise ValueError(f"Excluded source leaked into {part} predictions")
        rank = ids.index(sample_id) + 1 if sample_id in ids else None
        count = prediction["candidate_count"]
        result[part] = dict(filename=source["filename"], sample_id=sample_id, rank=rank,
                            candidate_count=count, eligible_for_retrieval=not excluded and count > 1,
                            status=prediction["status"], top3=prediction["top3"],
                            timing=compare_events(prediction["events"], source["hits"]))
    return dict(mode="source_excluded" if excluded else "source_present", parts=result)

def markdown(result):
    excluded = result["mode"] == "source_excluded"
    lines = [
        "# 원본 제외 검색" if excluded else "# 원본 포함 검색",
        "",
        "| 파트 | 고유 후보 | Top 1 | Top 2 | Top 3 | 실제 파일 | 실제 순위 | 타격 일치/실제 · 검출 |",
        "|---|---:|---|---|---|---|---|---|",
    ]
    for part, row in result["parts"].items():
        names = [entry["filename"].replace("|", "\\|") for entry in row["top3"]]
        names += ["—"] * (3 - len(names))
        if excluded:
            rank = "후보에서 제외"
        elif not row["eligible_for_retrieval"]:
            rank = "검색 실적 제외"
        else:
            rank = f'{row["rank"]}/{row["candidate_count"]}위' if row["rank"] else "미검출"
        timing = row["timing"]
        filename = row["filename"].replace("|", "\\|")
        lines.append("| " + " | ".join(
            [part, str(row["candidate_count"]), *names, filename, rank,
             f'{timing["matched"]}/{timing["expected"]} · {timing["detected"]}']) + " |")
    lines.extend(["", "타격 일치는 ±30 ms 이내에서 일대일로 매칭했습니다.", ""])
    return "\n".join(lines)

def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--predictions", required=True)
    cli.add_argument("--truth", required=True)
    cli.add_argument("--out", type=Path, required=True)
    cli.add_argument("--excluded", action="store_true")
    args = cli.parse_args()
    result = evaluate(read_json(args.predictions), read_json(args.truth), args.excluded)
    write_json(args.out.with_suffix(".json"), result)
    args.out.with_suffix(".md").write_text(markdown(result))
    print(markdown(result))

if __name__ == "__main__":
    main()
