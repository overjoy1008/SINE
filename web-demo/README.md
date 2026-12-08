# SINE public demo

Live demo: https://sine-drum-search-demo.overjoy1008.chatgpt.site/

Static, buildless HTML/CSS/JavaScript demo of Heads Up and See Parts of You.
Includes originals, Hybrid Demucs drum extractions, 143 unique sample previews,
160 ranked entries, and covers for all 30 local sample packs.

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
- `enrich-metadata.cjs`: refresh metadata from sibling `splice-samples/`.
- `fetch-pack-covers.py`: download official pack covers with resumable progress.

To refresh metadata and cover assets, run from `web-demo/`:

```sh
python3 fetch-pack-covers.py
node enrich-metadata.cjs
```

The refresh scripts require the local `splice-samples/` metadata library;
the deployed site runs independently of that library.
