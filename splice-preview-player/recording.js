function encodeWav(audio) {
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  const bytesPerSample = 2;
  const blockAlign = channels.length * bytesPerSample;
  const dataSize = audio.length * blockAlign;
  if (dataSize > 0xffffffff - 36) throw new Error("WAV 파일로 저장하기에는 녹음이 너무 깁니다.");

  const header = new DataView(new ArrayBuffer(44));
  const writeTag = (offset, tag) => {
    for (let i = 0; i < tag.length; i++) header.setUint8(offset + i, tag.charCodeAt(i));
  };

  writeTag(0, "RIFF");
  header.setUint32(4, 36 + dataSize, true);
  writeTag(8, "WAVE");
  writeTag(12, "fmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, channels.length, true);
  header.setUint32(24, audio.sampleRate, true);
  header.setUint32(28, audio.sampleRate * blockAlign, true);
  header.setUint16(32, blockAlign, true);
  header.setUint16(34, 16, true);
  writeTag(36, "data");
  header.setUint32(40, dataSize, true);

  const pcm = new DataView(new ArrayBuffer(dataSize));
  let offset = 0;
  for (let frame = 0; frame < audio.length; frame++) {
    for (const channel of channels) {
      const sample = Math.max(-1, Math.min(1, channel[frame]));
      pcm.setInt16(offset, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
      offset += bytesPerSample;
    }
  }

  return new Blob([header.buffer, pcm.buffer], { type: "audio/wav" });
}

export async function decodeWav(recording, context, fromPreview = false) {
  if (!recording.size) throw new Error("오디오 데이터가 비어 있습니다.");

  let audio;
  try {
    audio = await context.decodeAudioData(await recording.arrayBuffer());
  } catch {
    throw new Error(fromPreview
      ? "이 미리 듣기 응답을 표준 오디오로 읽을 수 없어 저장하지 않았습니다."
      : "녹음 데이터를 WAV로 변환하지 못했습니다.");
  }

  if (!audio.length) throw new Error("디코딩한 오디오에 저장할 샘플이 없습니다.");
  return { wav: encodeWav(audio), duration: audio.duration };
}
