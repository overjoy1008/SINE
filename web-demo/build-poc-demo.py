"""Export saved Hybrid Demucs retrieval runs into the standalone SINE demo."""
import argparse
import ctypes as ct
import ctypes.util
from hashlib import sha256
import json
from pathlib import Path
import shutil
import sys
from urllib.parse import quote

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "poc"))
from audio import read_wav

RATE = 48000
PARTS = ("Kick", "Snare", "Clap", "Hi-hat")


def digest(path):
    return sha256(Path(path).read_bytes()).hexdigest()


def read_assignment(path, variable):
    text = path.read_text()
    prefix = f"window.{variable} = "
    if not text.startswith(prefix):
        raise ValueError(f"Unexpected data assignment in {path}")
    return json.loads(text[len(prefix):].strip().removesuffix(";"))


def write_assignment(path, variable, data):
    serialized = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    path.write_text(f"window.{variable} = {serialized};\n")


class AudioInfo(ct.Structure):
    _fields_ = [
        ("frames", ct.c_longlong), ("samplerate", ct.c_int),
        ("channels", ct.c_int), ("format", ct.c_int),
        ("sections", ct.c_int), ("seekable", ct.c_int),
    ]


class Mp3Writer:
    """Use the installed libsndfile MP3 encoder without an FFmpeg executable."""

    def __init__(self):
        library = ctypes.util.find_library("sndfile")
        if not library:
            raise RuntimeError("libsndfile with MPEG Layer III support is required")
        self.lib = ct.CDLL(library)
        signatures = {
            "sf_format_check": ([ct.POINTER(AudioInfo)], ct.c_int),
            "sf_open": ([ct.c_char_p, ct.c_int, ct.POINTER(AudioInfo)], ct.c_void_p),
            "sf_writef_float": ([ct.c_void_p, ct.POINTER(ct.c_float), ct.c_longlong], ct.c_longlong),
            "sf_close": ([ct.c_void_p], ct.c_int),
            "sf_strerror": ([ct.c_void_p], ct.c_char_p),
            "sf_version_string": ([], ct.c_char_p),
        }
        for name, (arguments, result) in signatures.items():
            function = getattr(self.lib, name)
            function.argtypes, function.restype = arguments, result
        self.version = self.lib.sf_version_string().decode()

    def encode(self, path, audio):
        info = AudioInfo(0, RATE, audio.shape[1], 0x230000 | 0x0082, 0, 0)
        if not self.lib.sf_format_check(ct.byref(info)):
            raise RuntimeError("The installed libsndfile cannot write MP3")
        temporary = path.with_name(path.name + ".tmp")
        handle = self.lib.sf_open(str(temporary).encode(), 0x20, ct.byref(info))
        if not handle:
            raise RuntimeError(self.lib.sf_strerror(None).decode())
        try:
            for start in range(0, len(audio), 65536):
                chunk = np.ascontiguousarray(audio[start:start + 65536], dtype=np.float32)
                written = self.lib.sf_writef_float(
                    handle, chunk.ctypes.data_as(ct.POINTER(ct.c_float)), len(chunk)
                )
                if written != len(chunk):
                    raise RuntimeError(self.lib.sf_strerror(handle).decode())
        finally:
            closed = self.lib.sf_close(handle)
        if closed:
            raise RuntimeError("Could not finish MP3 encoding")
        temporary.replace(path)
        decoded = AudioInfo()
        handle = self.lib.sf_open(str(path).encode(), 0x10, ct.byref(decoded))
        if not handle:
            raise RuntimeError(f"Encoded MP3 could not be reopened: {path}")
        self.lib.sf_close(handle)
        if decoded.frames != len(audio) or decoded.samplerate != RATE:
            raise RuntimeError(f"Encoded MP3 duration changed: {path}")


def waveform(audio):
    edges = np.linspace(0, len(audio), 321, dtype=int)
    return [round(float(np.max(np.abs(audio[a:b]))), 4)
            for a, b in zip(edges[:-1], edges[1:])]


def build(protocol_path, dist):
    protocol = json.loads(protocol_path.read_text())
    catalog = Path(protocol["catalog"])
    if digest(catalog) != protocol["catalog_sha256"]:
        raise ValueError("Catalog changed after retrieval")
    root = Path(__file__).resolve().parents[1]
    for source, expected in protocol["source_hashes"].items():
        if digest(root / source) != expected:
            raise ValueError(f"Analysis source changed after retrieval: {source}")
    inventory = json.loads(Path(protocol["inventory"]).read_text())
    library = Path(inventory["root"])
    by_id = {row["sample_id"]: row["path"] for row in inventory["rows"] if "sample_id" in row}
    tracks_path = dist / "tracks.js"
    previous = read_assignment(tracks_path, "sineTracks")
    preserved = next(row for row in previous if row["id"] == protocol["preserved_track_id"])
    baseline = json.loads((protocol_path.parent / "see-parts-preserved.json").read_text())
    if preserved != baseline:
        raise ValueError("The track that must be preserved has changed")
    for relative, expected in protocol["preserved_audio_sha256"].items():
        if digest(dist / relative) != expected:
            raise ValueError(f"Preserved audio changed: {relative}")
    previews_path = dist / "preview-files.js"
    previews = read_assignment(previews_path, "sinePreviewFiles")
    next_preview = max(int(Path(name).stem) for name in previews.values()) + 1
    covers = json.loads((dist / "pack-covers.json").read_text())
    cover_by_url = {cover["url"]: cover["image"] for cover in covers}
    encoder = Mp3Writer()
    tracks, provenance = [], []
    for item in protocol["tracks"]:
        source = Path(item["source"])
        if digest(source) != item["input_sha256"]:
            raise ValueError(f"Source audio changed: {source.name}")
        analysis = Path(item["analysis_dir"])
        stem = analysis / "drums.wav"
        separation = json.loads(stem.with_suffix(".json").read_text())
        if (separation["input_sha256"] != item["input_sha256"]
                or separation["model"] != protocol["model"]):
            raise ValueError(f"Drum extraction does not match: {source.name}")
        predictions = json.loads((analysis / "predictions.json").read_text())
        media = {}
        for kind, path in [("original", source), ("drums", stem)]:
            audio = read_wav(path, RATE)
            relative = f"audio/{item['id']}-{kind}.mp3"
            encoder.encode(dist / relative, audio)
            media[kind] = dict(path=relative, seconds=len(audio) / RATE, peaks=waveform(audio))
        parts = {}
        for part in PARTS:
            result = predictions["parts"][part]
            ids = result["ranking_ids"][:20]
            if len(ids) != 20 or len(set(ids)) != 20:
                raise ValueError(f"Expected 20 unique {part} candidates: {item['id']}")
            top = {entry["sample_id"]: entry for entry in result["top3"]}
            candidates = []
            for rank, sample_id in enumerate(ids, 1):
                relative = by_id[sample_id]
                original = library / relative
                metadata = json.loads(original.with_suffix(".json").read_text())
                if relative not in previews:
                    preview = f"samples/{next_preview:03d}.wav"
                    shutil.copyfile(original, dist / preview)
                    previews[relative] = preview
                    next_preview += 1
                elif digest(original) != digest(dist / previews[relative]):
                    raise ValueError(f"Existing preview differs from its source: {relative}")
                pack_url = metadata.get("pack_url")
                cover = cover_by_url.get(pack_url)
                if not cover or not (dist / cover).is_file():
                    raise ValueError(f"Missing sample pack cover: {relative}")
                page = metadata.get("source_page") or pack_url
                if not page or not page.startswith("https://splice.com/"):
                    raise ValueError(f"Missing official sample source: {relative}")
                candidates.append(dict(
                    rank=rank, name=original.name, file=relative,
                    source=page.split("#")[0] + "#:~:text=" + quote(original.name, safe=""),
                    pack=metadata.get("pack") or Path(relative).parts[0],
                    score=top.get(sample_id, {}).get("score"),
                    sampleType=metadata.get("sample_type"), tags=metadata.get("tags", []),
                    duration=metadata.get("duration_seconds", metadata.get("preview_duration_seconds")),
                    key=metadata.get("key"), bpm=metadata.get("bpm"),
                    packUrl=pack_url, packCover=cover,
                ))
            parts[part] = dict(candidates=candidates, count=result["candidate_count"])
        tracks.append(dict(id=item["id"], title=item["title"], version=item["version"],
                           media=media, parts=parts))
        provenance.append(dict(
            id=item["id"], title=item["title"], version=item["version"],
            source_filename=source.name, input_sha256=item["input_sha256"],
            stem_sha256=digest(stem), predictions_sha256=digest(analysis / "predictions.json"),
            source_sample_rate=item["source_sample_rate"], source_frames=item["source_frames"],
            separation_sample_rate=separation["sample_rate"],
            torch=separation["torch"], torchaudio=separation["torchaudio"],
            candidate_counts={part: parts[part]["count"] for part in PARTS},
        ))
        print(f"Exported {item['title']}: 4 parts × 20 candidates", flush=True)
    tracks.append(preserved)
    write_assignment(tracks_path, "sineTracks", tracks)
    write_assignment(previews_path, "sinePreviewFiles", previews)
    manifest = dict(
        model=protocol["model"], model_sha256=protocol["model_sha256"],
        catalog_sha256=protocol["catalog_sha256"], source_hashes=protocol["source_hashes"],
        analysis_rate=24000, top_k=20, parts=list(PARTS), audio_encoder=encoder.version,
        tracks=provenance + [dict(id=preserved["id"], title=preserved["title"],
                                 version=preserved["version"], preserved_existing_result=True,
                                 audio_sha256=protocol["preserved_audio_sha256"])],
    )
    (dist / "analysis-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    for relative, expected in protocol["preserved_audio_sha256"].items():
        if digest(dist / relative) != expected:
            raise RuntimeError(f"Preserved audio changed during export: {relative}")
    print(f"Ready: {len(tracks)} tracks, 480 ranked entries, {len(previews)} unique previews")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--protocol", required=True, type=Path)
    cli.add_argument("--dist", type=Path, default=Path(__file__).resolve().parent / "dist")
    args = cli.parse_args()
    build(args.protocol.resolve(), args.dist.resolve())


if __name__ == "__main__":
    main()
