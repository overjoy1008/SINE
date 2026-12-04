export async function decodeWav(recording) {
  if (!recording.size) throw new Error("오디오 데이터가 비어 있습니다.");

  const context = new OfflineAudioContext(2, 1, sineWav.sampleRate);
  let audio;
  try {
    audio = await context.decodeAudioData(await recording.arrayBuffer());
  } catch {
    throw new Error("녹음 데이터를 WAV로 변환하지 못했습니다.");
  }

  if (!audio.length) throw new Error("디코딩한 오디오에 저장할 샘플이 없습니다.");
  return { wav: sineWav.encode(audio), duration: audio.duration };
}
