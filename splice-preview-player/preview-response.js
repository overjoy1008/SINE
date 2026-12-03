(() => {
  "use strict";

  const previewOrigin = "https://spliceproduction.s3.us-west-1.amazonaws.com";
  const previewPath = /^\/audio_samples\/[^/]+\/[^/]+\.mp3$/i;
  const maxWavBytes = 32 * 1024 * 1024;
  let capture;

  function isPreviewUrl(value) {
    try {
      const url = new URL(value);
      return url.origin === previewOrigin && previewPath.test(url.pathname);
    } catch {
      return false;
    }
  }

  function finish(active, result) {
    if (capture !== active) return;
    capture = null;
    window.postMessage({ type: "sine:preview-result", id: active.id, ...result }, location.origin);
  }

  function reserve(active, url) {
    if (!active || capture !== active || !isPreviewUrl(url)) return false;
    if (active.claimed) {
      finish(active, { error: "동시에 여러 미리 듣기 요청이 감지되어 저장하지 않았습니다." });
      return false;
    }
    active.claimed = true;
    return true;
  }

  function accept(active, url, status, contentRange, contentType) {
    if (capture !== active) return;
    if (!isPreviewUrl(url) || status !== 200 || contentRange ||
        !/^audio\/(?:mpeg|mp3)(?:\s*;|$)/i.test(contentType)) {
      finish(active, { error: "완전한 MP3 미리 듣기 응답을 받지 못했습니다." });
    }
  }

  function wavFromAudioBuffer(audio) {
    const channels = audio.numberOfChannels;
    const frames = audio.length;
    const sampleRate = audio.sampleRate;
    const dataBytes = frames * channels * 2;
    if (!channels || !frames || !Number.isFinite(sampleRate) ||
        !Number.isSafeInteger(dataBytes) || dataBytes + 44 > maxWavBytes) {
      throw new Error("재생용 오디오 데이터의 크기가 올바르지 않습니다.");
    }

    const bytes = new ArrayBuffer(dataBytes + 44);
    const view = new DataView(bytes);
    function tag(offset, value) {
      for (let index = 0; index < value.length; index++) view.setUint8(offset + index, value.charCodeAt(index));
    }
    tag(0, "RIFF");
    view.setUint32(4, dataBytes + 36, true);
    tag(8, "WAVE");
    tag(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    tag(36, "data");
    view.setUint32(40, dataBytes, true);

    const channelData = Array.from({ length: channels }, (_, index) => audio.getChannelData(index));
    let offset = 44;
    for (let frame = 0; frame < frames; frame++) {
      for (const channel of channelData) {
        const value = Math.max(-1, Math.min(1, channel[frame]));
        view.setInt16(offset, Math.round(value * (value < 0 ? 32768 : 32767)), true);
        offset += 2;
      }
    }
    return new Blob([bytes], { type: "audio/wav" });
  }

  function observeDecoded(active, audio) {
    if (capture !== active || !active.claimed || active.delivered) return;
    if (!audio || Math.abs(audio.duration - active.expectedSeconds) > 1.25) return;
    active.delivered = true;
    try {
      finish(active, { blob: wavFromAudioBuffer(audio), duration: audio.duration });
    } catch (error) {
      finish(active, { error: error.message });
    }
  }

  document.addEventListener("sine:preview-arm", ({ detail }) => {
    if (typeof detail?.id !== "string" || !Number.isFinite(detail.expectedSeconds)) return;
    capture = { id: detail.id, expectedSeconds: detail.expectedSeconds, claimed: false, delivered: false };
  });
  document.addEventListener("sine:preview-disarm", ({ detail }) => {
    if (capture?.id === detail) capture = null;
  });

  const fetch = window.fetch;
  window.fetch = function (...args) {
    const active = capture;
    const request = Reflect.apply(fetch, this, args);
    const input = args[0];
    if (!reserve(active, input instanceof Request ? input.url : input)) return request;
    return request.then((response) => {
      accept(active, response.url, response.status, response.headers.get("content-range"), response.headers.get("content-type"));
      return response;
    }, (error) => {
      finish(active, { error: "Splice에서 미리 듣기 응답을 받지 못했습니다." });
      throw error;
    });
  };

  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function (data, onSuccess, onFailure) {
    const active = capture;
    const success = typeof onSuccess === "function" ? (audio) => {
      observeDecoded(active, audio);
      onSuccess(audio);
    } : undefined;
    const result = Reflect.apply(decode, this, [data, success, onFailure]);
    if (active && result?.then) result.then((audio) => observeDecoded(active, audio), () => {});
    return result;
  };
})();
