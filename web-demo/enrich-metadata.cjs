const fs = require('node:fs');
const path = require('node:path');
global.window = {};
require('./dist/tracks.js');
const covers = fs.existsSync('dist/pack-covers.json') ? JSON.parse(fs.readFileSync('dist/pack-covers.json', 'utf8')) : [];
let matched = 0;
for (const track of window.sineTracks) for (const part of Object.values(track.parts)) {
  for (const candidate of part.candidates) {
    const source = path.resolve('../splice-samples', candidate.file.replace(/\.wav$/i, '.json'));
    if (!fs.existsSync(source)) continue;
    const meta = JSON.parse(fs.readFileSync(source, 'utf8'));
    Object.assign(candidate, {
      packUrl: meta.pack_url ?? null,
      packCover: covers.find(pack => pack.url === meta.pack_url)?.image ?? null,
      sampleType: meta.sample_type ?? null,
      tags: meta.tags ?? [],
      duration: meta.duration_seconds ?? meta.preview_duration_seconds ?? null,
      key: meta.key ?? null,
      bpm: meta.bpm ?? null,
    });
    matched++;
  }
}
fs.writeFileSync('dist/tracks.js', 'window.sineTracks = ' + JSON.stringify(window.sineTracks) + ';\n');
console.log(`Enriched ${matched} ranked entries from source JSON`);
