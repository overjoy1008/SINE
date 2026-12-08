"""Shared WAV I/O and analysis primitives."""
import json
from math import gcd
from pathlib import Path

import numpy as np
from scipy import fft, signal
from scipy.io import wavfile

RATE = 24000
RENDER_RATE = 48000
PARTS = ("Kick", "Snare", "Clap", "Hi-hat")
BANDS = {
    "Kick": (35, 185),
    "Snare": (155, 5200),
    "Clap": (400, 7000),
    "Hi-hat": (3800, 11200),
}
FEATURE_LENGTH = 3600
TEMPLATE_LENGTH = 1440
HOP = 120
FFT_SIZE = 1024

def read_json(path):
    return json.loads(Path(path).read_text())

def write_json(path, value):
    Path(path).write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")

def read_wav(path, rate):
    source_rate, audio = wavfile.read(path)
    if audio.dtype == np.uint8:
        audio = (audio.astype(np.float32) - 128) / 128
    elif np.issubdtype(audio.dtype, np.signedinteger):
        audio = audio.astype(np.float32) / float(-np.iinfo(audio.dtype).min)
    else:
        audio = audio.astype(np.float32)
    if audio.ndim == 1:
        audio = audio[:, None]
    if audio.shape[1] > 2:
        audio = audio.mean(axis=1, keepdims=True)
    if source_rate != rate:
        factor = gcd(source_rate, rate)
        audio = signal.resample_poly(audio, rate // factor, source_rate // factor, axis=0)
    if not len(audio) or not np.all(np.isfinite(audio)):
        raise ValueError("WAV is empty or contains nonfinite values")
    return audio.astype(np.float32, copy=False)

def write_wav(path, audio, rate=RENDER_RATE):
    pcm = np.clip(np.rint(audio * 32768), -32768, 32767).astype(np.int16)
    wavfile.write(path, rate, pcm)

def onset_index(audio):
    peak = np.max(np.abs(audio))
    if peak <= 1e-6:
        raise ValueError("Silent WAV")
    return int(np.flatnonzero(np.max(np.abs(audio), axis=1) >= 0.012 * peak)[0])

def normalized_shot(audio):
    audio = audio[onset_index(audio):]
    return audio / np.max(np.abs(audio))

def frames(audio, indices, length):
    indices = np.asarray(indices, dtype=int)
    left = max(0, -int(indices.min()))
    right = max(0, int(indices.max()) + length - len(audio))
    if left or right:
        audio = np.pad(audio, (left, right))
    return np.lib.stride_tricks.sliding_window_view(audio, length)[indices + left]

def bandpass(audio, part):
    sos = signal.butter(2, BANDS[part], btype="bandpass", fs=RATE, output="sos")
    return signal.sosfilt(sos, audio, axis=-1).astype(np.float32)

def mel_bank():
    hz = np.fft.rfftfreq(FFT_SIZE, 1 / RATE)
    # A low-end breakpoint preserves kick fundamentals in the 1024-point FFT.
    mel_edges = np.linspace(np.log1p(550 / 700), np.log1p(11900 / 700), 25)
    edges = np.r_[[20, 45, 75, 110, 155, 215, 300, 410], 700 * np.expm1(mel_edges)]
    up = (hz[:, None] - edges[:-2]) / (edges[1:-1] - edges[:-2])
    down = (edges[2:] - hz[:, None]) / (edges[2:] - edges[1:-1])
    return np.maximum(0, np.minimum(up, down)).astype(np.float32)

MEL = mel_bank()
WINDOW = signal.windows.hann(FFT_SIZE, sym=False).astype(np.float32)

def spectral_bands(audio, starts):
    windowed = frames(audio, starts, FFT_SIZE) * WINDOW
    spectrum = np.abs(fft.rfft(windowed)) ** 2
    return spectrum @ MEL

def descriptors(audio, starts):
    """Attack, body and tail log energies, plus relative decay across six intervals."""
    starts = np.asarray(starts, dtype=int)
    offsets = np.arange(-240, 2641, 240)
    bands = spectral_bands(audio, (starts[:, None] + offsets).ravel())
    bands = bands.reshape(len(starts), len(offsets), -1)
    phases = np.stack([bands[:, a:b].mean(axis=1) for a, b in
                       ((0, 3), (3, 7), (7, len(offsets)))], axis=1)
    peak = np.maximum(phases.max(axis=(1, 2), keepdims=True), 1e-12)
    log_bands = np.clip(np.log10(np.maximum(phases / peak, 1e-4)), -4, 0) / 4
    segments = frames(audio, starts, FEATURE_LENGTH).reshape(len(starts), 6, -1)
    envelope = (segments ** 2).mean(axis=2)
    envelope /= np.maximum(envelope.max(axis=1, keepdims=True), 1e-12)
    log_decay = np.log10(np.maximum(envelope, 1e-4)) / 4
    return np.column_stack((log_bands.reshape(len(starts), -1), log_decay)).astype(np.float32)

def stereo(audio, pan=0):
    if audio.shape[1] == 1:
        audio = np.repeat(audio, 2, axis=1)
    return audio * np.sqrt([1 - pan, 1 + pan])

def add_at(output, start, audio, gain):
    count = min(len(audio), len(output) - start)
    if count > 0:
        output[start:start + count] += audio[:count] * gain
