"""Blind query using only the mix and a precomputed, deduplicated audio catalog."""
import argparse
from pathlib import Path

import numpy as np
from scipy import fft, signal

from audio import (HOP, MEL, PARTS, RATE, TEMPLATE_LENGTH, bandpass, descriptors, frames,
                   read_wav, write_json)

SHIFT = 720
OFFSETS = np.arange(-600, 601, 240)
MIN_SEPARATION_S = 0.065

def band_onsets(mono):
    starts = np.arange(0, len(mono), HOP)
    traces, filtered = {}, {}
    for part in PARTS:
        filtered[part] = bandpass(mono, part)
        windows = frames(filtered[part], starts - HOP, 2 * HOP)
        rms = np.sqrt((windows ** 2).mean(axis=1))
        floor = max(np.quantile(rms, 0.90) * 0.08, 0.00015)
        level = np.log1p(rms / floor)
        before = np.pad(level, (3, 0), mode="edge")[:-3]
        # A small lead lets an attack starting at sample zero produce a detection.
        before[:3] = 0
        flux = np.maximum(0, level - before)
        peaks, _ = signal.find_peaks(
            np.r_[0, flux, 0], height=0.40, prominence=0.26,
            distance=round(MIN_SEPARATION_S * RATE / HOP),
        )
        traces[part] = (rms, flux, peaks - 1)
    return starts, traces, filtered

def event_queries(part, starts, traces):
    rms, flux, peaks = traces[part]
    if not len(peaks):
        return np.array([], dtype=int), np.array([], dtype=np.float32)
    adjacent = {
        "Kick": ("Snare", "Hi-hat"), "Snare": ("Kick", "Hi-hat"),
        "Clap": ("Kick", "Hi-hat"), "Hi-hat": ("Kick", "Snare"),
    }[part]
    # Overlap reduces a detection's influence without making the parts exclusive.
    interference = np.zeros(len(peaks))
    for other in adjacent:
        adjacent_rms, adjacent_flux, _ = traces[other]
        ratio = adjacent_rms[peaks] / max(np.quantile(adjacent_rms, 0.9), 0.00015)
        interference += np.minimum(2.0, adjacent_flux[peaks]) * np.minimum(1.0, ratio)
    quality = flux[peaks] / (1 + 0.36 * interference)
    chosen = np.argsort(-quality, kind="stable")[:140]
    return starts[peaks[chosen]], quality[chosen].astype(np.float32)

def feature_weights(part):
    centers = (np.fft.rfftfreq(1024, 1 / RATE) @ MEL) / np.maximum(MEL.sum(axis=0), 1)
    limits = {"Kick": (32, 290), "Snare": (145, 5900), "Clap": (450, 7800),
              "Hi-hat": (2800, 12000)}
    lower, upper = limits[part]
    relevant = (centers >= lower) & (centers <= upper)
    bands = np.where(relevant, 1.0, 0.12)
    weights = np.r_[np.tile(bands, 3) * np.repeat([1.0, 0.78, 0.55], len(bands)),
                    np.tile(0.65, 6)]
    return np.sqrt(weights / weights.sum()).astype(np.float32)

def spectral_distances(mono, onsets, features, part):
    query = descriptors(mono, (onsets[:, None] + OFFSETS).ravel())
    weights = feature_weights(part)
    query *= weights
    model = features * weights
    squared = ((query ** 2).sum(axis=1)[:, None] + (model ** 2).sum(axis=1)
               - 2 * (query @ model.T))
    distances = np.sqrt(np.maximum(squared, 0))
    return distances.reshape(len(onsets), len(OFFSETS), len(model)).min(axis=1)

def match_waveforms(audio, onsets, templates):
    """Locally align normalized band-limited templates to each candidate event."""
    chunks = frames(audio, onsets - SHIFT, TEMPLATE_LENGTH + 2 * SHIFT)
    size = fft.next_fast_len(chunks.shape[1] + TEMPLATE_LENGTH - 1)
    spectra = fft.rfft(chunks, size, axis=1)
    sums = np.column_stack((np.zeros(len(chunks)), np.cumsum(chunks ** 2, axis=1, dtype=np.float64)))
    energy = np.sqrt(np.maximum(sums[:, TEMPLATE_LENGTH:] - sums[:, :-TEMPLATE_LENGTH], 1e-10))
    scores = np.zeros((len(templates), len(chunks)), np.float32)
    lags = np.zeros(scores.shape, dtype=int)
    for i, template in enumerate(templates):
        kernel = fft.rfft(template[::-1], size)
        dot = fft.irfft(spectra * kernel, size, axis=1)[:, TEMPLATE_LENGTH - 1:chunks.shape[1]]
        normalized = dot / (energy * max(np.linalg.norm(template), 1e-8))
        lags[i] = normalized.argmax(axis=1)
        scores[i] = np.clip(normalized.max(axis=1), 0, 1)
    return scores, lags - SHIFT

def no_result(count, reason):
    return dict(status=reason, candidate_count=count, top3=[], ranking_ids=[], events=[])

def rank_part(part, mono, filtered, starts, traces, rows, features, templates):
    count = len(rows)
    if not count:
        return no_result(0, "no_candidates")
    onsets, quality = event_queries(part, starts, traces)
    if not len(onsets):
        return no_result(count, "no_onsets")
    distances = spectral_distances(mono, onsets, features, part)
    # Aggregate across many events and allow candidates to ignore unrelated onsets.
    relevance = distances / np.maximum(np.median(distances, axis=1, keepdims=True), 0.035)
    weighted = distances / np.clip(quality[:, None] / np.median(quality), 0.78, 1.28)
    k = min(18, max(3, len(onsets) // 3), len(onsets))
    best = np.argsort(weighted, axis=0, kind="stable")[:k]
    aggregate = np.take_along_axis(distances, best, axis=0).mean(axis=0)
    aggregate += 0.038 * np.take_along_axis(relevance, best, axis=0).mean(axis=0)
    # The shortlist includes the strongest aggregate and unusually close individual matches.
    closest = np.argsort(aggregate, kind="stable")[:96]
    individual = np.argsort(relevance, axis=1, kind="stable")[:, :3].ravel()
    shortlist = np.union1d(closest, individual)
    correlation, lags = match_waveforms(filtered, onsets, templates[shortlist])
    support = min(8, max(3, len(onsets) // 6), len(onsets))
    strong = np.sort(correlation, axis=1)[:, -support:].mean(axis=1)
    # High repeated waveform agreement can identify an exact hit. Weak correlation
    # does not override the timbral score in the substitute search.
    aggregate[shortlist] -= 0.21 * np.maximum(0, (strong - 0.67) / 0.33) ** 1.45
    order = np.argsort(aggregate, kind="stable")
    winner = order[0]
    winner_index = int(np.searchsorted(shortlist, winner))
    winner_corr = correlation[winner_index]
    tracing = strong[winner_index] >= 0.78
    if tracing:
        # A high hat can remain audible and aligned even when a kick overlaps.
        # Low-band periodic waveforms require a stricter threshold.
        fraction = {"Kick": 0.90, "Snare": 0.73, "Clap": 0.73, "Hi-hat": 0.53}[part]
        selected = np.flatnonzero(winner_corr >= max(0.46, strong[winner_index] * fraction))
        event_times = onsets[selected] + lags[winner_index, selected]
        confidence = winner_corr[selected]
    else:
        d = distances[:, winner]
        typical = np.median(d) + 1e-6
        selected = np.flatnonzero((d <= typical * 1.06) & (quality >= np.median(quality) * 0.64))
        event_times = onsets[selected] - HOP
        confidence = quality[selected] / quality.max()
    if not len(selected):
        return no_result(count, "no_supported_onsets")
    events = []
    by_strength = np.argsort(-confidence, kind="stable")
    for i in by_strength:
        t = int(max(0, event_times[i]))
        if any(abs(t - event["sample"]) < RATE * MIN_SEPARATION_S for event in events):
            continue
        events.append(dict(sample=t, time_s=t / RATE, strength=float(confidence[i])))
    representatives = sorted(event["time_s"] for event in events[:8])
    events.sort(key=lambda e: e["sample"])
    top = []
    for rank, candidate in enumerate(order[:3], 1):
        times = representatives if rank == 1 else sorted(
            max(0, int(onsets[i]) - HOP) / RATE for i in best[:8, candidate]
        )
        top.append(dict(rank=rank, filename=Path(rows[candidate, 2]).name,
                        sample_id=str(rows[candidate, 0]), path=str(rows[candidate, 2]),
                        score=float(aggregate[candidate]), representative_times_s=times))
    return dict(status="ranked", candidate_count=count, top3=top,
                ranking_ids=rows[order, 0].tolist(), events=events,
                onset_candidates=len(onsets), waveform_evidence=float(strong[winner_index]),
                event_method="band-onset and waveform alignment" if tracing else "band-onset and timbral fit")

def search(mix, catalog):
    audio = read_wav(mix, RATE).mean(axis=1)
    starts, traces, filtered = band_onsets(audio)
    results = {}
    with np.load(catalog, allow_pickle=False) as data:
        rows, features, templates = (data[k] for k in ("rows", "features", "templates"))
        for part in PARTS:
            mask = rows[:, 1] == part
            results[part] = rank_part(part, audio, filtered[part], starts, traces,
                                      rows[mask], features[mask], templates[mask])
    return dict(score_direction="lower is better", score_kind="timbral distance with waveform agreement bonus",
                analysis_rate=RATE, parts=results)

def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--mix", required=True)
    cli.add_argument("--catalog", required=True)
    cli.add_argument("--out", required=True)
    args = cli.parse_args()
    write_json(args.out, search(args.mix, args.catalog))

if __name__ == "__main__":
    main()
