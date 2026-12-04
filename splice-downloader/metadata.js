const readSpliceMetadata = (() => {
  // Splice's public Instruments and Genres catalogs classify otherwise untyped row tags.
  const instrumentTags = new Set((
    "drums|kicks|snares|hats|claps|toms|cymbals|breaks|808|vocals|female vocals|male vocals|vocal fx|spoken word|vocoder|vocal phrases|screams|vocal shouts|whisper vocals|dialogue|" +
    "percussion|shakers|conga|tambourine|bongos|cowbells|woodblock|bells|djembe|timbales|synth|leads|arp|plucks|brass & woodwinds|brass and woodwinds|saxophone|trumpet|trombone|flute|harmonica|" +
    "keys|piano|electric piano|wurlitzer|organ|clavinet|guitar|electric guitar|acoustic guitar|bass|sub|fx|strings|violin|cello|viola"
  ).split("|"));
  const genreTags = new Set((
    "hip hop|trap|rnb|r&b|pluggnb|rage|drill|uk drill|lo-fi hip hop|boom bap|brazilian funk|soul|neo soul|future soul|reggaeton|dancehall|jersey club|moombahton|future bass|glitch hop|" +
    "techno|house|tech house|deep house|nu disco|afro house|amapiano|disco|electro|minimal techno|dub techno|hard techno|uk garage|speed garage|rave|melodic techno|french house|acid house|bass house|progressive house|melodic house|big room house|hardstyle|" +
    "pop|edm|indie pop|afropop & afrobeats|hyperpop|synth-pop|k-pop|bedroom pop|dream pop|drift phonk|trap edm|trance|psytrance|psy trance|eurodance|future house|fidget house|tropical house|" +
    "rock|indie rock|indie dance|jazz|blues|gospel|heavy metal|funk|dub|reggae|afrobeat|folk|country|classical|shoegaze|emo|punk|post-punk|bossa nova|cumbia|salsa|flamenco|samba|" +
    "bass music|drum and bass|jungle|jump up dnb|drumstep|breakbeat|dubstep|tearout dubstep|grime|leftfield bass|" +
    "downtempo|ambient|synthwave|chillout|indie electronic|chillwave|idm|experimental|industrial|chiptune|trip hop|footwork|african|asian|brazilian|caribbean|indian|latin american|middle eastern|south asian|cinematic|game audio"
  ).split("|"));

  function knownText(value) {
    const text = value?.trim();
    return text && !/^[-–—]+$/.test(text) ? text : null;
  }

  return (row, filename) => {
    const packLink = row.querySelector('a[href^="/sounds/packs/"], a.pack-art[href]');
    const packName = knownText(packLink?.textContent)?.replace(/^Go to\s+(.+)\s+pack$/i, "$1") ?? null;
    const [duration, key, tempo] = Array.from(row.querySelectorAll(".cell--metadata"), (cell) => knownText(cell.textContent));
    const bpm = tempo && /^\d+(?:\.\d+)?$/.test(tempo) && Number(tempo) > 0 ? Number(tempo) : null;
    const icon = row.querySelector('[data-qa="fileIcon"] use');
    const glyph = icon?.getAttribute("href") || icon?.getAttribute("xlink:href");
    const sampleType = glyph === "#icon-oneshot" ? "one-shot" : glyph === "#icon-loop" ? "loop" : null;

    const tags = [...new Set(Array.from(row.querySelectorAll(".cell--filename .tags a"),
      (tag) => knownText(tag.textContent)).filter(Boolean))];

    return {
      sample: filename,
      key: key ?? null,
      bpm,
      pack: packName,
      pack_url: packLink?.href ?? null,
      sample_type: sampleType,
      tags,
      instruments: tags.filter((tag) => instrumentTags.has(tag.toLowerCase())),
      genres: tags.filter((tag) => genreTags.has(tag.toLowerCase())),
      duration: duration ?? null,
    };
  };
})();
