function filenamePart(value) {
  return value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().replace(/\.+$/, "");
}

export function sampleFileParts(metadata) {
  const base = filenamePart(metadata.sample.replace(/\.(?:wav|mp3|aiff?|flac|ogg|webm|m4a)$/i, "")) || "sample";
  const pack = filenamePart(metadata.pack || "") || "Unknown Pack";
  return { pack, base };
}
