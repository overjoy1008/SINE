"""Sample alignment and multiresolution time-frequency distances for mono audio."""
import argparse

import numpy as np
from scipy import fft, signal

from audio import BANDS, RENDER_RATE as RATE, frames, normalized_shot, read_wav, write_json

WINDOWS = (512, 1024, 2048)
HOP = 240
EDGES_HZ = np.array([0, 47, 94, 141, 188, 250, 315, 400, 500, 630, 800, 1000,
                     1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000,
                     10000, 12500, 16000, 20000, 24000])
EPS = 1e-10

def cosine(x, y):
    denom = np.linalg.norm(x) * np.linalg.norm(y)
    return float(np.clip(x @ y / denom, -1, 1)) if denom > EPS else None

def focus_filter(audio, part):
    sos = signal.butter(2, BANDS[part], fs=RATE, btype="bandpass", output="sos")
    return signal.sosfilt(sos, audio)

def shot_mono(path):
    sample = normalized_shot(read_wav(path, RATE)).mean(axis=1).astype(np.float64)
    if np.linalg.norm(sample) < EPS:
        raise ValueError(f"No audible mono signal in {path}")
    return sample

def best_offset(region, anchor, template, radius):
    """Find the candidate onset in a local anchor ± radius window."""
    offset = int(anchor) - radius
    clip = frames(region, [offset], len(template) + 2 * radius)[0]
    dots = signal.correlate(clip, template, mode="valid", method="fft")
    energy = np.r_[0.0, np.cumsum(clip ** 2)]
    norm = np.linalg.norm(template) * np.sqrt(
        np.maximum(0, energy[len(template):] - energy[:-len(template)]))
    scores = np.divide(dots, norm, out=np.zeros_like(dots), where=norm > EPS)
    # Favor the unshifted estimate when correlations tie.
    lags = np.arange(len(scores)) - radius
    choice = np.lexsort((np.abs(lags), -np.round(np.abs(scores), 10)))[0]
    return offset + int(choice)

def stft(audio, size):
    centers = np.arange(0, len(audio), HOP)
    win = signal.windows.hann(size, sym=False)
    return np.abs(fft.rfft(frames(audio, centers - size // 2, size) * win)) * (2 / win.sum())

def stft_distances(reference, candidate):
    results = []
    magnitudes = None
    for size in WINDOWS:
        a, b = stft(reference, size), stft(candidate, size)
        peak = max(float(a.max()), float(b.max()))
        floor = max(EPS, peak * 10 ** (-55 / 20))
        active = np.maximum(a, b) > floor
        a_db, b_db = 20 * np.log10(np.maximum(a, floor)), 20 * np.log10(np.maximum(b, floor))
        mae = float(np.abs(a_db - b_db)[active].mean()) if active.any() else None
        ref_norm = np.linalg.norm(a[active])
        convergence = float(np.linalg.norm((a - b)[active]) / ref_norm) if ref_norm > EPS else None
        results.append(dict(window_ms=size / RATE * 1000, db_mae=mae, convergence=convergence))
        magnitudes = (a, b)
    return results, magnitudes

def band_matrix(size):
    # Integrate weighted overlap with the FFT-bin interval to avoid holes at
    # low frequencies where the requested band edges straddle an FFT bin.
    centers = fft.rfftfreq(size, 1 / RATE)
    half = RATE / size / 2
    low, high = np.maximum(0, centers - half), np.minimum(RATE / 2, centers + half)
    overlap = np.minimum(high[:, None], EDGES_HZ[1:]) - np.maximum(low[:, None], EDGES_HZ[:-1])
    return np.maximum(0, overlap) / (high - low)[:, None]

BAND_MATRIX = band_matrix(WINDOWS[-1])

def pair_images(a, b):
    power_a, power_b = (x ** 2 @ BAND_MATRIX for x in (a, b))
    peak = max(float(power_a.max()), float(power_b.max()), EPS)
    floor_db = -65
    map_a, map_b = (10 * np.log10(np.maximum(x / peak, 10 ** (floor_db / 10)))
                    for x in (power_a, power_b))
    delta = map_b - map_a
    display_delta = [
        [round(float(d), 1) if max(a_db, b_db) > floor_db + 1 else None
         for d, a_db, b_db in zip(row_delta, row_a, row_b)]
        for row_delta, row_a, row_b in zip(delta, map_a, map_b)
    ]
    return dict(bands_hz=EDGES_HZ.tolist(), hop_ms=1000 * HOP / RATE,
                window_ms=1000 * WINDOWS[-1] / RATE, floor_db=floor_db,
                reference_db=np.round(map_a, 1).tolist(), candidate_db=np.round(map_b, 1).tolist(),
                delta_db=display_delta)

def waveform_view(a, b, bins=260):
    scale = max(float(np.max(np.abs(a))), float(np.max(np.abs(b))), EPS)
    edges = np.linspace(0, len(a), min(bins, len(a)) + 1, dtype=int)

    def ranges(clip):
        return [[round(float(chunk.min() / scale), 3), round(float(chunk.max() / scale), 3)]
                for chunk in (clip[l:r] for l, r in zip(edges[:-1], edges[1:]))]

    return dict(reference=ranges(a), candidate=ranges(b), duration_ms=1000 * len(a) / RATE)

def pair_metrics(reference, candidate, include_images=True):
    # A single gain match preserves the relative amount of energy in each band over time.
    a, b = reference, candidate
    gain = np.linalg.norm(a) / max(np.linalg.norm(b), EPS)
    matched = b * gain
    resolution, magnitudes = stft_distances(a, matched)
    result = dict(waveform_r=cosine(a, b), rms_gain_db=float(20 * np.log10(max(gain, EPS))),
                  resolution=resolution)
    if include_images:
        result.update(waveform=waveform_view(a, matched), maps=pair_images(*magnitudes))
    return result

def inspect_hit(mix, mix_band, candidate, candidate_band, part, time_s, imagery=False):
    length = round(0.250 * RATE)
    anchor = round(RATE * time_s)
    template_length = round((0.080 if part == "Kick" else 0.055) * RATE)
    template = frames(candidate_band, [0], template_length)[0]
    index = best_offset(mix_band, anchor, template, radius=round(0.025 * RATE))
    a = frames(mix, [index], length)[0]
    b = frames(candidate, [0], length)[0]
    # Comparison gain is set in the selected part's focus band so the broadband
    # residual still shows energy from any accompanying instruments.
    target_band = frames(mix_band, [index], length)[0]
    model_band = frames(candidate_band, [0], length)[0]
    spectral = pair_metrics(target_band, model_band, include_images=False)
    gain = 10 ** (spectral["rms_gain_db"] / 20)
    result = dict(time_s=time_s, aligned_s=index / RATE, lag_ms=(index - anchor) * 1000 / RATE,
                  band_waveform_r=cosine(target_band[:template_length], template),
                  wide_attack_r=cosine(a[:template_length], b[:template_length]),
                  band_resolution=spectral["resolution"], band_gain_db=spectral["rms_gain_db"])
    if imagery:
        _, magnitudes = stft_distances(a, b * gain)
        result.update(waveform=waveform_view(a, b * gain), maps=pair_images(*magnitudes))
    return result

def inspect_pair(reference, candidate, duration_s):
    size = round(duration_s * RATE)
    radius = round(0.006 * RATE)
    template = frames(reference, [0], min(size, round(0.070 * RATE)))[0]
    offset = best_offset(candidate, 0, template, radius)
    a = frames(reference, [0], size)[0]
    b = frames(candidate, [offset], size)[0]
    return dict(pair_metrics(a, b), offset_ms=offset * 1000 / RATE, window_s=duration_s)

def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("reference")
    cli.add_argument("candidate")
    cli.add_argument("--duration", type=float, default=0.4)
    cli.add_argument("--out", required=True)
    args = cli.parse_args()
    if not 0.04 <= args.duration <= 4.0:
        cli.error("Duration must be between 0.04 and 4 seconds")
    write_json(args.out, inspect_pair(shot_mono(args.reference), shot_mono(args.candidate), args.duration))

if __name__ == "__main__":
    main()
