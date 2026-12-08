"""Serve local SINE reviews with lazy per-candidate analysis and WAV seeking."""
import argparse
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
from threading import Lock
from urllib.parse import parse_qs, urlsplit

import numpy as np

from audio import RENDER_RATE as RATE, read_json, read_wav
from build_mir import compare_candidate, comparison_times
from similarity import focus_filter, shot_mono

RANGE = re.compile(r"bytes=(\d{0,15})-(\d{0,15})")

class Review:
    def __init__(self, directory):
        self.directory = directory.resolve()
        self.index = (self.directory / "index.html").read_bytes().replace(
            b"</head>", b'<meta name="sine-live" content="1">\n</head>', 1)
        config = read_json(self.directory / "review-config.json")
        self.prediction_path = Path(config["predictions"])
        self.source_path = Path(config["source"])
        self.parts = read_json(self.prediction_path)["parts"]
        inventory = read_json(config["inventory"])
        self.root = Path(inventory["root"]).resolve()
        self.paths = {row["sample_id"]: row["path"] for row in inventory["rows"]
                      if "sample_id" in row}
        self.lock = Lock()
        self.mix = None
        self.filtered = {}

    def sample(self, part, rank):
        if rank < 1:
            raise KeyError(rank)
        sample_id = self.parts[part]["ranking_ids"][rank - 1]
        path = (self.root / self.paths[sample_id]).resolve()
        if not path.is_relative_to(self.root):
            raise KeyError(sample_id)
        return path

    @lru_cache(maxsize=32)
    def analysis(self, part, rank):
        path = self.sample(part, rank)
        with self.lock:
            if self.mix is None:
                self.mix = read_wav(self.source_path, RATE).mean(axis=1).astype(np.float64)
            if part not in self.filtered:
                self.filtered[part] = focus_filter(self.mix, part)
            mix, mix_band = self.mix, self.filtered[part]
        times = comparison_times(self.parts[part]["events"], len(mix) / RATE)
        analysis = compare_candidate(mix, mix_band, shot_mono(path), part, times)
        return json.dumps(analysis, separators=(",", ":"), allow_nan=False).encode()

class ReviewHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.respond(send_body=True)

    def do_HEAD(self):
        self.respond(send_body=False)

    def respond(self, send_body):
        url = urlsplit(self.path)
        if url.path == "/":
            self.send_response(302)
            self.send_header("Location", "/" + next(iter(self.server.reviews)) + "/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        slug, _, name = url.path.lstrip("/").partition("/")
        review = self.server.reviews.get(slug)
        if review is None:
            self.send_error(404)
            return
        try:
            if name in ("", "index.html"):
                if url.path == "/" + slug:
                    self.send_response(302)
                    self.send_header("Location", "/" + slug + "/")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                else:
                    self.send_bytes(review.index, "text/html; charset=utf-8", send_body)
            elif name in ("mix.wav", "signal-analysis.json", "predictions.json"):
                path = review.prediction_path if name == "predictions.json" else review.directory / name
                self.send_asset(path, "audio/wav" if name.endswith(".wav") else "application/json",
                                send_body)
            elif name in ("sample", "analysis"):
                params = parse_qs(url.query, max_num_fields=4)
                part, rank = params["part"][0], int(params["rank"][0])
                if name == "sample":
                    self.send_asset(review.sample(part, rank), "audio/wav", send_body)
                else:
                    self.send_bytes(review.analysis(part, rank), "application/json", send_body)
            else:
                self.send_error(404)
        except (KeyError, IndexError, ValueError, FileNotFoundError):
            self.send_error(404)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def send_bytes(self, data, content_type, send_body):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if send_body:
            self.wfile.write(data)

    def send_asset(self, path, content_type, send_body):
        with path.open("rb") as stream:
            size = path.stat().st_size
            start, end = 0, size - 1
            range_header = self.headers.get("Range")
            if range_header:
                match = RANGE.fullmatch(range_header.strip())
                if match:
                    first, last = match.groups()
                    if first:
                        start = int(first)
                        if last:
                            end = min(end, int(last))
                    elif last and int(last) > 0:
                        start = max(0, size - int(last))
                    else:
                        start = size
                else:
                    start = size
                if start >= size or start > end:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
            self.send_response(206 if range_header else 200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(end - start + 1))
            self.send_header("Accept-Ranges", "bytes")
            if range_header:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            if send_body:
                stream.seek(start)
                remaining = end - start + 1
                while remaining > 0:
                    block = stream.read(min(remaining, 128 * 1024))
                    if not block:
                        break
                    self.wfile.write(block)
                    remaining -= len(block)

def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--review", type=Path, action="append", required=True)
    cli.add_argument("--port", type=int, default=8765)
    args = cli.parse_args()
    reviews = {path.name: Review(path) for path in args.review}
    if len(reviews) != len(args.review):
        cli.error("Review directory names must be unique")
    with ThreadingHTTPServer(("127.0.0.1", args.port), ReviewHandler) as server:
        server.reviews = reviews
        for slug in reviews:
            print(f"http://127.0.0.1:{server.server_port}/{slug}/", flush=True)
        server.serve_forever()

if __name__ == "__main__":
    main()
