# SINE public demo

Live demo: https://sine-demo-page.overjoy1008.chatgpt.site/

Static, buildless HTML/CSS/JavaScript demo with six reference tracks:

| Track | Version |
| --- | --- |
| Heads Up | 애스파 스타일 · full track |
| STAY | Original |
| ALL I CAN TAKE | Original |
| Dracula | JENNIE Remix |
| Perfect Celebrity | Original, with vocals |
| See Parts of You | Existing Minimal Mix · Instrumental result, unchanged |

Includes originals, Hybrid Demucs drum extractions, 406 bundled sample previews,
480 ranked entries (20 per instrument per track), and covers for all 30 local
sample packs. Every preview WAV is copied unchanged from the local library.

## Run locally

From the repository root:

```sh
python3 -m http.server 8080 --directory web-demo/dist
```

Open http://localhost:8080. No package installation or build step is needed.
Serve over HTTP rather than opening index.html directly.

Click a result to play or stop it. Up/Down selects candidates, Left replays
the selected sample from the beginning, and Right does nothing. Samples
are fully decoded and cached in browser memory before playback. The upload
box is a disabled placeholder. Retrieval results are precomputed; this site
does not run separation or retrieval in the browser.

## Files

- `dist/`: complete deployable site, including static audio and covers.
- `dist/tracks.js`: rankings, source JSON metadata, reference waveform peaks.
- `dist/preview-files.js`: candidate paths mapped to bundled previews.
- `dist/pack-covers.json`: cover provenance and official pack URLs.
- `dist/analysis-manifest.json`: model, catalog and source hashes, plus per-track
  separation and retrieval provenance; contains no local absolute paths.
- `build-poc-demo.py`: export saved separation/search runs and copy their Top 20
  previews while preserving the existing See Parts of You object and audio.
- `enrich-metadata.cjs`: refresh metadata from sibling `splice-samples/`.
- `fetch-pack-covers.py`: download official pack covers with resumable progress.

To refresh metadata and cover assets, run from `web-demo/`:

```sh
python3 fetch-pack-covers.py
node enrich-metadata.cjs
```

The refresh scripts require the local `splice-samples/` metadata library;
the deployed site runs independently of that library.

## Rebuild the six-track demo

The analysis uses the existing `poc/separate_drums.py` and `poc/search-blind`
commands, the cached `HDEMUCS_HIGH_MUSDB_PLUS` model, and the same deduplicated
catalog as the original two tracks. Intermediate stems, predictions and the
local protocol are kept under the ignored `outputs/sine-poc/` directory.
Perfect Celebrity uses the original song rather than its official instrumental.

After running separation and retrieval, export from the repository root:

```sh
OPENBLAS_NUM_THREADS=1 python3 web-demo/build-poc-demo.py \
  --protocol outputs/sine-poc/public-demo-six-tracks-20261209/protocol.json
```

The exporter requires NumPy, SciPy and libsndfile with MP3 support. Waveform
previews use the original public-demo convention: 48 kHz, 320 peak bins and
four decimal places. Retrieval still uses the original 24 kHz analysis engine.
The existing See Parts of You ranking, metadata and MP3 files are preserved.
