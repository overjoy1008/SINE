"""Extract a drum stem locally with torchaudio's pretrained Hybrid Demucs."""
import argparse
from hashlib import sha256
from pathlib import Path

import numpy as np
from scipy.io import wavfile
import torch
import torchaudio

from audio import read_wav, stereo, write_json


def predict_drums(model, source, drum_index, sample_rate):
    """Process a whole short excerpt or overlap-add up to eight-second chunks."""
    size = 8 * sample_rate
    overlap = sample_rate
    if source.shape[-1] <= size:
        return model(source[None])[0, drum_index]

    length = source.shape[-1]
    result = torch.zeros_like(source)
    weight = torch.zeros(length, dtype=source.dtype)
    for start in range(0, length, size - overlap):
        end = min(start + size, length)
        estimate = model(source[None, :, start:end])[0, drum_index]
        gain = torch.ones(end - start, dtype=estimate.dtype)
        width = min(overlap, len(gain))
        ramp = torch.linspace(0, 1, width, dtype=estimate.dtype)
        if start > 0:
            gain[:width] = ramp
        if end < length:
            gain[-width:] = ramp.flip(0)
        result[:, start:end] += estimate * gain
        weight[start:end] += gain
        if end == length:
            break
    return result / weight.clamp_min(1e-8)


def extract(path, output, threads):
    torch.set_num_threads(threads)
    bundle = torchaudio.pipelines.HDEMUCS_HIGH_MUSDB_PLUS
    model = bundle.get_model().eval()
    rate = bundle.sample_rate
    source = torch.from_numpy(stereo(read_wav(path, rate)).astype(np.float32).T.copy())
    reference = source.mean(dim=0)
    offset = reference.mean()
    scale = reference.std(unbiased=False).clamp_min(1e-6)
    index = model.sources.index("drums")
    with torch.inference_mode():
        drums = predict_drums(model, (source - offset) / scale, index, rate) * scale
    output.parent.mkdir(parents=True, exist_ok=True)
    # A float output preserves model gain, including peaks above full scale.
    wavfile.write(output, rate, drums.T.contiguous().numpy())
    write_json(output.with_suffix(".json"), dict(
        engine="torchaudio", model="HDEMUCS_HIGH_MUSDB_PLUS", input_file=path.name,
        input_sha256=sha256(path.read_bytes()).hexdigest(), sample_rate=rate,
        frames=drums.shape[-1], channels=drums.shape[0], device="CPU",
        torch=torch.__version__, torchaudio=torchaudio.__version__))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mix", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    if args.threads < 1:
        parser.error("threads must be positive")
    extract(args.mix, args.out, args.threads)


if __name__ == "__main__":
    main()
