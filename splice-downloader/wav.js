const sineWav = (() => {
  const sampleRate = 48000;
  const bytesPerSample = 3;
  const headerSize = 68;
  // Chrome messages carry the preview as base64, so leave room below 64 MiB.
  const maxPreviewBytes = 47 * 1024 * 1024;
  const pcmSubtype = [1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113];

  function headerFor(channels, dataSize) {
    const blockAlign = channels * bytesPerSample;
    const header = new Uint8Array(headerSize);
    const view = new DataView(header.buffer);
    const writeTag = (offset, tag) => {
      for (let i = 0; i < tag.length; i++) header[offset + i] = tag.charCodeAt(i);
    };

    writeTag(0, "RIFF");
    view.setUint32(4, headerSize - 8 + dataSize + (dataSize % 2), true);
    writeTag(8, "WAVE");
    writeTag(12, "fmt ");
    view.setUint32(16, 40, true);
    view.setUint16(20, 0xfffe, true); // WAVE_FORMAT_EXTENSIBLE
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 24, true);
    view.setUint16(36, 22, true); // Size of the format extension
    view.setUint16(38, 24, true); // Valid bits per sample
    view.setUint32(40, ({ 1: 4, 2: 3 })[channels] ?? 0, true);
    header.set(pcmSubtype, 44);
    writeTag(60, "data");
    view.setUint32(64, dataSize, true);
    return header;
  }

  function encode(audio) {
    if (audio.sampleRate !== sampleRate) {
      throw new Error("오디오를 48 kHz로 변환하지 못했습니다.");
    }
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
    const dataSize = audio.length * channels.length * bytesPerSample;
    const paddedSize = dataSize + (dataSize % 2);
    if (paddedSize > 0xffffffff - (headerSize - 8)) {
      throw new Error("WAV 파일로 저장하기에는 오디오가 너무 깁니다.");
    }

    const pcm = new Uint8Array(paddedSize);
    let offset = 0;
    for (let frame = 0; frame < audio.length; frame++) {
      for (const channel of channels) {
        const sample = Math.max(-8388608, Math.min(8388607, Math.round(channel[frame] * 8388608)));
        pcm[offset++] = sample & 0xff;
        pcm[offset++] = (sample >> 8) & 0xff;
        pcm[offset++] = (sample >> 16) & 0xff;
      }
    }
    return new Blob([headerFor(channels.length, dataSize), pcm], { type: "audio/wav" });
  }

  async function fromPreview(audio) {
    const channels = audio.numberOfChannels;
    const frames = Math.round(audio.length * sampleRate / audio.sampleRate);
    const dataSize = frames * channels * bytesPerSample;
    if (!Number.isSafeInteger(dataSize) || dataSize <= 0 ||
        headerSize + dataSize + (dataSize % 2) > maxPreviewBytes) {
      throw new Error("재생용 오디오 데이터의 크기가 올바르지 않습니다.");
    }

    if (audio.sampleRate !== sampleRate) {
      const context = new OfflineAudioContext(channels, frames, sampleRate);
      const source = context.createBufferSource();
      source.buffer = audio;
      source.connect(context.destination);
      source.start();
      audio = await context.startRendering();
    }
    return { blob: encode(audio), duration: audio.duration };
  }

  function isPreviewBlob(wav) {
    return wav instanceof Blob && wav.type === "audio/wav" &&
      wav.size > headerSize && wav.size <= maxPreviewBytes;
  }

  async function readInfo(wav) {
    const error = "저장할 파일이 48 kHz / 24비트 PCM WAV 형식과 일치하지 않습니다.";
    if (!(wav instanceof Blob) || wav.type !== "audio/wav" || wav.size <= headerSize) {
      throw new Error(error);
    }
    const bytes = await wav.slice(0, headerSize).arrayBuffer();
    const header = new DataView(bytes);
    const channels = header.getUint16(22, true);
    const dataSize = header.getUint32(64, true);
    const blockAlign = channels * bytesPerSample;
    if (!channels || channels > 32 || !dataSize || dataSize % blockAlign ||
        wav.size !== headerSize + dataSize + (dataSize % 2) ||
        !headerFor(channels, dataSize).every((byte, index) => byte === header.getUint8(index))) {
      throw new Error(error);
    }
    return {
      audio_format: "wav",
      sample_rate_hz: header.getUint32(24, true),
      bit_depth: header.getUint16(38, true),
      duration_seconds: dataSize / blockAlign / sampleRate,
    };
  }

  return { sampleRate, encode, fromPreview, isPreviewBlob, readInfo };
})();
