(() => {
  "use strict";

  const tableId = "asset-list-sample";
  const rowSelector = ".asset-row-wrap[role='row']";
  const playbackSelector = ".cell--playback button";
  const playerTransport = '.playback-row [data-qa$="PlaybackButton"]';
  const footerToggle = '.playback-row [data-qa="playPausePlaybackButton"]';
  const playbackKeys = new Set([" ", "ArrowUp", "ArrowDown", "MediaStop", "MediaPause", "MediaPlayPause",
    "MediaTrackNext", "MediaTrackPrevious"]);
  const startTimeoutMs = 8000;
  const playbackTimeoutMs = 180000;
  const gapMs = 250;
  const estimatedCreditUsd = 12.99 / 100;
  const previewRetryMs = 100;
  const previewReadyTimeoutMs = 800;
  const recordingPaddingMs = 100;
  const autoPageKey = "sine-auto-next-page";
  const autoRunKey = "sine-auto-run";
  let queue = null;
  let displayedTable = null;
  let displayedUrl = "";
  let fontsRequested = false;
  let folderRevision = 0;
  let badgeRevision = 0;
  let displayedSamples = [];
  let startIndex = 0;

  const panel = document.createElement("div");
  const shadow = panel.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host {
        all: initial;
        display: block;
        container-type: inline-size;
        min-width: 0;
        margin: 12px 0 16px;
        color-scheme: dark;
      }
      :host([hidden]), [hidden] { display: none; }
      *, *::before, *::after { box-sizing: border-box; }
      .console {
        --black: #000;
        --red: #c00;
        --white: #fff;
        --gray: #1a1a1a;
        --line: #383838;
        --muted: #b8b8b8;
        --sans: "SINE Inter", "SINE Noto Sans KR", "Noto Sans CJK KR", system-ui, sans-serif;
        --display: "SINE Archivo", "Arial Black", var(--sans);
        --mono: "SINE JetBrains Mono", ui-monospace, monospace;
        display: grid;
        grid-template-columns: clamp(136px, 17%, 205px) minmax(0, 1fr) auto;
        grid-template-areas: "identity monitor transport";
        min-height: 98px;
        border: 1px solid var(--line);
        background: var(--gray);
        color: var(--white);
        font: 400 13px/1.45 var(--sans);
      }
      .identity {
        grid-area: identity;
        display: flex;
        flex-direction: column;
        justify-content: center;
        min-width: 0;
        padding: 10px 17px 12px;
        border-inline-start: 5px solid var(--red);
        background:
          repeating-linear-gradient(128deg, transparent 0 9px, #ffffff0c 9px 10px, transparent 10px 16px),
          linear-gradient(110deg, #360000, var(--black) 86%);
      }
      .wordmark {
        display: block;
        font: 400 clamp(30px, 5cqw, 42px)/.92 var(--display);
        letter-spacing: -.055em;
      }
      .format {
        margin-top: 8px;
        color: #c4c4c4;
        font: 400 10px/1.2 var(--mono);
        letter-spacing: .1em;
        white-space: nowrap;
      }
      .monitor {
        grid-area: monitor;
        display: flex;
        flex-direction: column;
        justify-content: center;
        min-width: 0;
        padding: 12px 18px;
        border-inline-start: 1px solid var(--line);
      }
      .state, .transport, .position { display: flex; align-items: center; }
      .queue {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
        align-items: center;
        gap: 8px;
      }
      .position { gap: 6px; }
      .position-label { color: var(--muted); font-size: 11px; font-weight: 700; white-space: nowrap; }
      .position-number {
        min-width: 56px;
        color: var(--white);
        font: 700 12px/1 var(--mono);
        text-align: center;
        white-space: nowrap;
      }
      .state { gap: 7px; color: var(--muted); font-weight: 700; }
      .state::before { content: ""; flex: 0 0 6px; height: 6px; background: #777; }
      .console:is([data-state="recording"], [data-state="detecting"], [data-state="error"]) .state { color: #ff8f8f; }
      .console:is([data-state="recording"], [data-state="detecting"], [data-state="error"], [data-state="done"]) .state::before {
        background: var(--red);
      }
      .count { justify-self: end; color: var(--muted); font: 400 12px/1.2 var(--mono); white-space: nowrap; }
      .count-label { margin-inline-end: 5px; font: 700 11px/1 var(--sans); }
      .count strong { color: var(--white); font-size: 17px; font-weight: 700; }
      .readout { min-width: 0; margin: 5px 0 8px; }
      .sample {
        display: block;
        overflow: hidden;
        color: var(--white);
        font: 700 17px/1.35 var(--mono);
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .message { margin: 0; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
      .savings { display: grid; gap: 2px; margin: auto 0 0; color: #bdbdbd; font: 700 10px/1.2 var(--sans); letter-spacing: .01em; }
      .savings-line { display: flex; align-items: baseline; gap: 5px; white-space: nowrap; }
      .savings-value { color: var(--white); font: 700 17px/1 var(--mono); letter-spacing: -.04em; }
      .savings-cost { color: #ff8f8f; font: 700 13px/1 var(--mono); }
      .sample:not([hidden]) + .message { margin-top: 3px; }
      progress {
        display: block;
        width: 100%;
        height: 3px;
        margin: 0;
        appearance: none;
        border: 0;
        border-radius: 0;
        background: #3a3a3a;
      }
      progress::-webkit-progress-bar { background: #3a3a3a; }
      progress::-webkit-progress-value { background: var(--red); transition: width 150ms ease-out; }
      .transport-actions { display: grid; grid-template-columns: repeat(3, max-content); align-items: stretch; gap: 8px; }
      .auto-next { display: inline-flex; align-items: center; gap: 7px; color: var(--muted); font-size: 11px; font-weight: 700; cursor: pointer; user-select: none; }
      .auto-next input { width: 15px; height: 15px; margin: 0; accent-color: var(--red); cursor: pointer; }
      .auto-next input:disabled { cursor: default; }
      .folder-picker {
        align-self: flex-end;
        min-height: 30px;
        max-width: 170px;
        padding: 0 8px;
        border-color: #555;
        background: transparent;
        color: var(--muted);
      }
      .folder-picker:hover:not(:disabled) { border-color: var(--white); color: var(--white); }
      .folder-name { overflow: hidden; text-overflow: ellipsis; }
      .transport {
        grid-area: transport;
        flex-direction: column;
        justify-content: center;
        align-self: stretch;
        gap: 8px;
        padding: 12px 15px;
        border-inline-start: 1px solid var(--line);
        background: #111;
      }
      button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        min-height: 40px;
        padding: 0 13px;
        border: 1px solid transparent;
        border-radius: 0;
        font: 700 13px/1 "SINE IBM Plex Sans KR", var(--sans);
        white-space: nowrap;
        cursor: pointer;
        transition: color 150ms ease, background-color 150ms ease, border-color 150ms ease, transform 150ms ease;
      }
      button:focus-visible { outline: 2px solid var(--white); outline-offset: 3px; }
      button:active:not(:disabled) { transform: scale(.98); }
      .position-step { min-width: 32px; min-height: 32px; padding: 0; border-color: #666; background: #111; color: var(--white); }
      .position-step:hover:not(:disabled) { border-color: var(--red); background: var(--red); }
      .position-step::before {
        content: "";
        width: 7px;
        height: 7px;
        border: solid currentColor;
        border-width: 0 2px 2px 0;
        transform: rotate(-45deg);
      }
      .position-step.previous::before { transform: rotate(135deg); }
      .detect, .record, .stop {
        height: 46px;
        min-height: 46px;
        padding-inline: 15px;
        gap: 9px;
        font-size: 16px;
      }
      .detect { background: var(--red); color: var(--white); }
      .detect:hover:not(:disabled) { background: var(--white); color: var(--red); }
      .detect::before { content: ""; flex: 0 0 10px; height: 10px; border: solid currentColor; border-width: 2px 0; }
      .record, .stop { border-color: #666; background: transparent; color: var(--white); }
      .record:hover:not(:disabled), .stop:hover:not(:disabled) { border-color: #aaa; background: #2a2a2a; }
      .record::before, .stop::before { content: ""; flex: 0 0 10px; height: 10px; background: currentColor; }
      .record::before { border-radius: 50%; }
      button:disabled { border-color: #353535; background: #1e1e1e; color: #888; cursor: default; }
      @container (max-width: 760px) {
        .console { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "identity transport" "monitor monitor"; }
        .identity { padding-inline: 12px; }
        .monitor { border-inline-start: 0; border-top: 1px solid var(--line); padding-inline: 12px; }
        .transport { padding-inline: 12px; }
      }
      @container (max-width: 500px) {
        .queue { grid-template-columns: minmax(0, 1fr) auto; }
        .position { grid-area: 2 / 1 / 3 / -1; justify-self: center; }
      }
      @container (max-width: 470px) {
        .console { grid-template-columns: minmax(0, 1fr); grid-template-areas: "identity" "monitor" "transport"; }
        .identity { min-height: 70px; }
        .transport { border-inline-start: 0; border-top: 1px solid var(--line); }
        .transport-actions { grid-template-columns: minmax(0, 1fr) auto auto; }
      }
      @media (prefers-reduced-motion: reduce) {
        button, progress::-webkit-progress-value { transition: none; }
        button:active:not(:disabled) { transform: none; }
      }
    </style>
    <section class="console" data-state="idle" aria-label="SINE 샘플 저장">
      <header class="identity">
        <strong class="wordmark">SINE</strong>
        <span class="format">WAV 4824</span>
        <p class="savings" hidden></p>
      </header>
      <div class="monitor">
        <div class="queue">
          <span class="state">녹음 대기</span>
          <div class="position" role="group" aria-label="시작 샘플 위치">
            <span class="position-label" aria-hidden="true">시작</span>
            <button type="button" class="position-step previous" aria-label="이전 샘플" disabled></button>
            <output class="position-number" aria-label="선택한 순번">0 / 0</output>
            <button type="button" class="position-step next" aria-label="다음 샘플" disabled></button>
          </div>
          <span class="count"><span class="count-label">다운로드 현황</span><strong>0</strong><span class="total"> / 0</span></span>
        </div>
        <div class="readout" role="status" aria-atomic="true">
          <span class="sample" hidden></span>
          <p class="message">선택한 샘플부터 시작합니다.</p>
        </div>
        <progress aria-label="이 페이지에 저장된 샘플 수" value="0" max="1"></progress>
      </div>
      <div class="transport">
        <button type="button" class="folder-picker" aria-label="저장 폴더 설정"><span class="folder-name">폴더 선택</span></button>
        <label class="auto-next"><input type="checkbox" class="auto-next-checkbox"><span>다음 페이지 자동 이동</span></label>
        <div class="transport-actions">
          <button type="button" class="detect">페이지 다운로드</button>
          <button type="button" class="record">녹음</button>
          <button type="button" class="stop" disabled>중지</button>
        </div>
      </div>
    </section>
  `;

  const consolePanel = shadow.querySelector(".console");
  const status = shadow.querySelector(".message");
  const savings = shadow.querySelector(".savings");
  const stateLabel = shadow.querySelector(".state");
  const sampleLabel = shadow.querySelector(".sample");
  const completedLabel = shadow.querySelector(".count strong");
  const totalLabel = shadow.querySelector(".total");
  const progress = shadow.querySelector("progress");
  const positionNumber = shadow.querySelector(".position-number");
  const previousButton = shadow.querySelector(".previous");
  const nextButton = shadow.querySelector(".next");
  const startButton = shadow.querySelector(".record");
  const detectButton = shadow.querySelector(".detect");
  const stopButton = shadow.querySelector(".stop");
  const folderButton = shadow.querySelector(".folder-picker");
  const folderName = shadow.querySelector(".folder-name");
  const autoNextCheckbox = shadow.querySelector(".auto-next-checkbox");

  const stateNames = {
    idle: "녹음 대기",
    checking: "저장 기록 확인",
    sharing: "탭 공유 대기",
    recording: "녹음 중",
    detecting: "미리 듣기 감지 중",
    saving: "파일 저장 중",
    done: "처리 완료",
    stopped: "녹음 중지",
    error: "확인 필요",
  };

  function showSample(name) {
    if (sampleLabel.textContent !== name) {
      sampleLabel.textContent = name;
      sampleLabel.title = name;
    }
    sampleLabel.hidden = !name;
  }

  function showState(state, message) {
    consolePanel.dataset.state = state;
    stateLabel.textContent = stateNames[state];
    status.textContent = message;
    status.removeAttribute("title");
  }

  function showSavings(count) {
    if (!Number.isFinite(count)) {
      savings.hidden = true;
      return;
    }
    const credits = Math.max(0, Math.trunc(count));
    const dollars = (credits * estimatedCreditUsd).toFixed(2);
    savings.innerHTML = `<span class="savings-line"><span>절약한 크레딧</span><strong class="savings-value">${credits.toLocaleString()}</strong></span><span class="savings-line"><span>예상 절약 금액</span><strong class="savings-cost">$${dollars}</strong></span>`;
    savings.title = `샘플 1개 = 1 크레딧 · Sounds 플랜 약 $${estimatedCreditUsd.toFixed(2)}/크레딧 기준`;
    savings.hidden = false;
  }

  async function refreshSavings() {
    const result = await chrome.runtime.sendMessage({ type: "countSavedSamples" }).catch(() => null);
    showSavings(result?.ok ? result.count : null);
  }

  function showSelection(samples) {
    const total = samples.length;
    startIndex = Math.min(startIndex, Math.max(total - 1, 0));
    const position = `${total ? startIndex + 1 : 0} / ${total}`;
    if (positionNumber.textContent !== position) positionNumber.textContent = position;
    previousButton.disabled = Boolean(queue) || startIndex === 0;
    nextButton.disabled = Boolean(queue) || startIndex + 1 >= total;
    showSample(samples[startIndex]?.name ?? "");
  }

  function moveSelection(offset) {
    if (queue || !displayedTable) return;
    const samples = sampleRows(displayedTable);
    startIndex = Math.min(Math.max(startIndex + offset, 0), Math.max(samples.length - 1, 0));
    showState("idle", "선택한 샘플부터 시작합니다.");
    showSelection(samples);
  }

  function showProgress(savedCount, total) {
    completedLabel.textContent = savedCount ?? "—";
    totalLabel.textContent = ` / ${total}`;
    progress.max = Math.max(total, 1);
    progress.value = savedCount ?? 0;
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function startRecorder(stream) {
    const mimeType = "audio/webm;codecs=opus";
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks = [];
    recorder.addEventListener("dataavailable", ({ data }) => {
      if (data.size) chunks.push(data);
    });
    const finished = new Promise((resolve, reject) => {
      recorder.addEventListener("stop", () => resolve(new Blob(chunks, { type: mimeType })), { once: true });
      recorder.addEventListener("error", ({ error }) => reject(error), { once: true });
    });
    finished.catch(() => {});
    // The tab may deliver its first audio frame only after the sample starts.
    recorder.start();
    return async () => {
      if (recorder.state !== "inactive") recorder.stop();
      return finished;
    };
  }

  function recordingData(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function playbackButton(row) {
    return row.querySelector(playbackSelector);
  }

  function playbackState(button) {
    return (button?.getAttribute("aria-label") || button?.textContent || "")
      .trim().toLowerCase();
  }

  function sampleName(row) {
    return row.querySelector(".cell--filename .filename")?.textContent.trim();
  }

  function sampleRows(table) {
    return Array.from(table.querySelectorAll(rowSelector), (row) => ({
      row,
      name: sampleName(row),
      packUrl: row.querySelector('a.pack-art[href], a[href^="/sounds/packs/"]')?.href,
    })).filter(({ name }) => name);
  }

  function sameList(before, after) {
    return before.length === after.length && before.every((sample, index) =>
      sample.row === after[index].row && sample.name === after[index].name && sample.packUrl === after[index].packUrl);
  }

  function sameSample(left, right) {
    return left.name === right.name && left.packUrl === right.packUrl;
  }

  function liveSampleRow(sample) {
    const table = document.getElementById(tableId);
    if (!table) return null;
    if (table.contains(sample.row) && sameSample(sample, {
      name: sampleName(sample.row),
      packUrl: sample.row.querySelector('a.pack-art[href], a[href^="/sounds/packs/"]')?.href,
    })) return sample.row;
    const match = sampleRows(table).find((item) => sameSample(sample, item));
    if (!match) return null;
    sample.row = match.row;
    return match.row;
  }

  async function waitForPlayButton(run, sample) {
    const { signal } = run.controller;
    const deadline = performance.now() + previewReadyTimeoutMs;
    do {
      signal.throwIfAborted();
      const row = liveSampleRow(sample);
      const button = row && playbackButton(row);
      if (button && !button.disabled && playbackState(button) === "play") return button;
      await delay(previewRetryMs);
    } while (performance.now() < deadline);
    signal.throwIfAborted();
    return null;
  }

  function showBadge(badge, state) {
    if (badge.dataset.state === state) return;
    const label = {
      saved: "SINE · 저장됨",
      new: "SINE · 미저장",
      unknown: "SINE · 저장 상태를 확인할 수 없음",
    }[state];
    badge.dataset.state = state;
    badge.title = label;
    badge.setAttribute("aria-label", label);
  }

  function ensureBadge(row) {
    const actions = row.querySelector(".cell--actions .asset-actions, .cell--actions");
    if (!actions) return null;
    // Place the indicator alongside the native action controls, outside any purchase form.
    const container = actions.querySelector(".asset-actions") || actions;
    let badge = container.querySelector(".sine-save-status");
    if (badge) return badge;
    badge = document.createElement("span");
    badge.className = "sine-save-status";
    badge.setAttribute("role", "img");
    showBadge(badge, "unknown");
    container.append(badge);
    return badge;
  }

  function showSavedStatus(samples, savedIndices) {
    showProgress(savedIndices?.size, samples.length);
    for (const [index, sample] of samples.entries()) {
      const row = liveSampleRow(sample);
      const badge = row && ensureBadge(row);
      if (badge) showBadge(badge, savedIndices ? savedIndices.has(index) ? "saved" : "new" : "unknown");
    }
  }

  async function refreshSavedBadges(samples = displayedSamples) {
    const revision = ++badgeRevision;
    if (!samples.length) return;
    const checked = await chrome.runtime.sendMessage({
      type: "findSavedSamples",
      samples: samples.map(({ row, name }) => readSpliceMetadata(row, name)),
    }).catch(() => null);
    if (revision !== badgeRevision || !sameList(displayedSamples, samples)) return;
    showSavedStatus(samples, checked?.ok ? new Set(checked.indices) : null);
  }

  function isPlaying(button) {
    return ["stop", "pause"].includes(playbackState(button));
  }

  function stopSplicePreview(run) {
    const row = run.current && liveSampleRow(run.current);
    const rowButton = row && playbackButton(row);
    if (isPlaying(rowButton)) {
      rowButton.click();
      return;
    }
    const footer = document.querySelector(footerToggle);
    const footerName = footer?.closest(".playback-row")?.querySelector('[data-qa="filename"]')?.textContent.trim();
    if (run.current && isPlaying(footer) && (run.activity === "녹음" || footerName === run.current.name)) footer.click();
  }

  function minimumPlaybackTime(duration) {
    const match = duration?.match(/^(\d+):(\d{2})$/);
    if (!match) return 0;
    // Splice displays whole seconds. Allow for rounding and UI update latency.
    return Math.max(0, (Number(match[1]) * 60 + Number(match[2]) - 1.1) * 1000);
  }

  function listenToSample(run, sample, button, duration) {
    return new Promise((resolve, reject) => {
      const { signal } = run.controller;
      let observedRow;
      let rowReadyAt;
      let startedAt;
      let unavailableAt;
      let poll;
      let timeout;
      const observer = new MutationObserver(inspect);

      function finish(error) {
        observer.disconnect();
        clearInterval(poll);
        clearTimeout(timeout);
        signal.removeEventListener("abort", abort);
        if (error) reject(error);
        else resolve();
      }

      function abort() {
        finish(signal.reason);
      }

      function inspect(records = []) {
        const now = performance.now();
        const row = liveSampleRow(sample);
        const currentButton = row && playbackButton(row);
        if (!currentButton) {
          unavailableAt ??= now;
          if (now - unavailableAt >= previewReadyTimeoutMs) {
            finish(new Error("녹음 중인 샘플을 찾을 수 없어 저장하지 않았습니다."));
          }
          return;
        }
        unavailableAt = undefined;
        if (observedRow !== row) {
          observer.disconnect();
          observer.observe(row, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
            attributeFilter: ["class", "aria-label"],
            attributeOldValue: true,
          });
          // A replacement row can briefly show its initial state during a render.
          rowReadyAt = observedRow ? now + previewRetryMs : now;
          observedRow = row;
        }

        const footer = document.querySelector(footerToggle);
        const footerName = footer?.closest(".playback-row")?.querySelector('[data-qa="filename"]')?.textContent.trim();
        const playing = isPlaying(currentButton) || (footerName === sample.name && isPlaying(footer));
        // A short one-shot can enter and leave the playing state in one mutation batch.
        const sampleItem = currentButton.closest(".asset-row");
        const playedInBatch = records.some(({ target, oldValue }) =>
          target === sampleItem && oldValue?.split(/\s+/).includes("playing")
        );

        if (startedAt === undefined && (playing || playedInBatch)) {
          startedAt = now;
          clearTimeout(timeout);
          timeout = setTimeout(() => finish(new Error("재생 종료를 확인하지 못했습니다.")), playbackTimeoutMs);
        }

        if (startedAt !== undefined && playbackState(currentButton) === "play" && !playing && now >= rowReadyAt) {
          if (now - startedAt < minimumPlaybackTime(duration)) {
            finish(new Error("샘플 재생이 끝나기 전에 중단됐습니다. 이 녹음은 저장하지 않았습니다."));
          } else {
            finish();
          }
        }
      }

      signal.addEventListener("abort", abort, { once: true });
      timeout = setTimeout(() => finish(new Error("미리 듣기가 시작되지 않았습니다. Splice에서 샘플을 직접 재생할 수 있는지 확인해 주세요.")), startTimeoutMs);
      poll = setInterval(inspect, previewRetryMs);
      inspect();
      button.click();
      inspect();
    });
  }

  function detectPreview(button, sample, duration, signal) {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const shown = duration?.match(/^(\d+):(\d{2})$/);
      if (!shown) {
        reject(new Error("목록에서 샘플 길이를 확인할 수 없습니다."));
        return;
      }
      const id = crypto.randomUUID();
      const expectedSeconds = Number(shown[1]) * 60 + Number(shown[2]);
      const timeout = setTimeout(() => finish(new Error(
        "미리 듣기 응답을 감지하지 못했습니다."
      )), startTimeoutMs);

      function finish(error, result) {
        clearTimeout(timeout);
        window.removeEventListener("message", receive);
        signal.removeEventListener("abort", abort);
        document.dispatchEvent(new CustomEvent("sine:preview-disarm", { detail: id }));
        if (error) reject(error);
        else resolve(result);
      }

      function abort() {
        finish(signal.reason);
      }

      function receive(event) {
        if (event.source !== window || event.origin !== location.origin) return;
        const { data } = event;
        if (data?.type !== "sine:preview-result" || data.id !== id) return;
        if (sineWav.isPreviewBlob(data.blob) &&
            Number.isFinite(data.duration) && Math.abs(data.duration - expectedSeconds) <= 1.25) {
          const row = liveSampleRow(sample);
          const isCurrent = row && (row.getAttribute("aria-selected") === "true" || isPlaying(playbackButton(row)));
          finish(isCurrent ? null : new Error("선택한 샘플의 재생을 확인하지 못해 저장하지 않았습니다."), data);
        } else {
          finish(new Error(data.error || "미리 듣기 응답이 비어 있습니다."));
        }
      }

      signal.addEventListener("abort", abort, { once: true });
      window.addEventListener("message", receive);
      document.dispatchEvent(new CustomEvent("sine:preview-arm", { detail: { id, expectedSeconds } }));
      button.click();
    });
  }

  function setRunning(running) {
    startButton.disabled = running;
    detectButton.disabled = running;
    folderButton.disabled = running;
    autoNextCheckbox.disabled = running;
    stopButton.disabled = !running;
  }

  function autoPageEnabled() {
    return autoNextCheckbox.checked;
  }

  function sameUrl(left, right) {
    try {
      const a = new URL(left, location.href);
      const b = new URL(right, location.href);
      a.hash = "";
      b.hash = "";
      return a.href === b.href;
    } catch (_) {
      return left === right;
    }
  }

  function nextPageControl() {
    const selectors = [
      'a[rel="next"]',
      'button[aria-label*="next" i]', 'a[aria-label*="next" i]',
      'button[title*="next" i]', 'a[title*="next" i]',
      'button[aria-label*="다음"]', 'a[aria-label*="다음"]',
    ];
    const direct = selectors.flatMap((selector) => [...document.querySelectorAll(selector)]);
    const candidates = direct.length ? direct : [...document.querySelectorAll("a[href], button")];
    return candidates.find((element) => {
      if (!(element instanceof HTMLElement) || element.closest("sine-panel")) return false;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || element.getAttribute("aria-disabled") === "true") return false;
      if ("disabled" in element && element.disabled) return false;
      const text = [element.getAttribute("aria-label"), element.getAttribute("title"), element.textContent]
        .filter(Boolean).join(" ").trim().toLowerCase();
      return direct.length ? true : /\b(next|older|more)\b|다음|이전 페이지/.test(text);
    }) || null;
  }

  function scheduleNextPage(activity) {
    if (!autoPageEnabled()) return false;
    const control = nextPageControl();
    if (!control) return false;
    const href = control instanceof HTMLAnchorElement ? control.href : "";
    if (href && sameUrl(href, location.href)) return false;
    const state = { sourceUrl: location.href, nextUrl: href || null, activity, createdAt: Date.now() };
    sessionStorage.setItem(autoRunKey, JSON.stringify(state));
    control.click();
    return true;
  }

  function maybeAutoStart(samples) {
    if (queue || !autoPageEnabled() || !samples.length) return;
    let pending;
    try { pending = JSON.parse(sessionStorage.getItem(autoRunKey) || "null"); } catch (_) { pending = null; }
    if (!pending || Date.now() - Number(pending.createdAt || 0) > 120000) {
      if (pending) sessionStorage.removeItem(autoRunKey);
      return;
    }
    if (pending.nextUrl && !sameUrl(pending.nextUrl, location.href)) return;
    sessionStorage.removeItem(autoRunKey);
    const detecting = pending.activity === "감지";
    setTimeout(() => { if (!queue && displayedSamples.length) void start(detecting); }, 0);
  }

  function stop(message, stopPreview = true) {
    if (!queue) return;
    const run = queue;
    if (run.controller.signal.aborted) return;
    run.controller.abort(new Error(message));
    if (stopPreview) stopSplicePreview(run);
  }

  function describeShareError(error) {
    if (error.name === "NotAllowedError") {
      if (/denied by (?:the )?system|system permission/i.test(error.message)) {
        return "시스템이 Chrome의 화면 공유를 막았습니다. 시스템의 화면 공유 권한을 확인해 주세요.";
      }
      return "Chrome이 탭 공유를 허용하지 않았습니다. 녹음 버튼을 다시 누르고 현재 Splice 탭과 탭 오디오를 공유해 주세요.";
    }
    if (error.name === "InvalidStateError") {
      return "현재 Splice 탭을 활성화한 뒤 녹음 버튼을 다시 눌러 주세요.";
    }
    if (error.name === "NotReadableError" || error.name === "AbortError") {
      return "Chrome이 탭 오디오를 가져오지 못했습니다. Splice 탭을 새로고침하고 다시 시도해 주세요.";
    }
    return error.message;
  }

  async function captureSample(run, sample, metadata, stream) {
    const { signal } = run.controller;
    const ready = await waitForPlayButton(run, sample);
    if (!ready) throw new Error("샘플의 재생 버튼을 찾지 못했습니다.");

    if (run.activity === "감지") {
      const detected = await detectPreview(ready, sample, metadata.duration, signal);
      metadata.capture_method = "decoded-preview";
      metadata.captured_at = new Date().toISOString();
      return detected.blob;
    }

    metadata.recorded_at = new Date().toISOString();
    const stopRecorder = startRecorder(stream);
    try {
      await delay(recordingPaddingMs);
      const button = await waitForPlayButton(run, sample);
      if (!button) throw new Error("샘플의 재생 버튼을 찾지 못했습니다.");
      await listenToSample(run, sample, button, metadata.duration);
      await delay(recordingPaddingMs);
      signal.throwIfAborted();
      const blob = await stopRecorder();
      if (!blob.size) throw new Error("녹음된 오디오 데이터가 비어 있습니다.");
      return blob;
    } finally {
      await stopRecorder().catch(() => {});
    }
  }

  async function start(detecting = false) {
    if (queue) return;
    const table = document.getElementById(tableId);
    const allSamples = table ? sampleRows(table) : [];
    showSelection(allSamples);
    const offset = startIndex;
    if (!allSamples.length) {
      showProgress(0, 0);
      showState("idle", "선택할 샘플이 없습니다.");
      return;
    }

    const run = {
      url: location.href,
      controller: new AbortController(),
      current: null,
      activity: detecting ? "감지" : "녹음",
    };
    const { signal } = run.controller;
    const handle = crypto.randomUUID();
    const metadataList = allSamples.map(({ row, name }) => readSpliceMetadata(row, name));
    queue = run;
    ++badgeRevision;
    setRunning(true);
    showSelection(allSamples);
    let capture;
    let files = 0;
    let skipped = 0;
    let failed = 0;
    let lastFailure = "";
    let message = "";
    let finalState = "done";
    let ownsHandle = false;
    let requestingShare = false;
    let shareErrorDetail = "";
    try {
      showState("checking", "이미 저장한 샘플을 확인합니다.");
      const saved = await chrome.runtime.sendMessage({ type: "findSavedSamples", samples: metadataList });
      signal.throwIfAborted();
      if (!saved?.ok) throw new Error(saved?.error || "저장 폴더를 확인하지 못했습니다.");
      const savedIndices = new Set(saved.indices);
      showSavedStatus(allSamples, savedIndices);
      if (allSamples.slice(offset).every((_, index) => savedIndices.has(offset + index))) {
        message = "선택한 위치부터 끝까지 모두 저장되어 있습니다.";
        return;
      }

      let audioTrack;
      let stream;
      if (!detecting) {
        if (!navigator.userActivation.isActive) {
          throw new Error("저장 기록을 확인했습니다. 녹음 버튼을 다시 눌러 주세요.");
        }
        showState("sharing", "Chrome 공유 창에서 이 Splice 탭과 탭 오디오를 선택하세요.");
        navigator.mediaDevices.setCaptureHandleConfig({ handle, permittedOrigins: [location.origin] });
        ownsHandle = true;
        requestingShare = true;
        capture = await navigator.mediaDevices.getDisplayMedia({
          video: { displaySurface: "browser" },
          audio: { suppressLocalAudioPlayback: false, restrictOwnAudio: false },
          preferCurrentTab: true,
          selfBrowserSurface: "include",
          systemAudio: "exclude",
          windowAudio: "exclude",
          surfaceSwitching: "exclude",
          monitorTypeSurfaces: "exclude",
        });
        requestingShare = false;
        signal.throwIfAborted();
        const [videoTrack] = capture.getVideoTracks();
        [audioTrack] = capture.getAudioTracks();
        if (videoTrack?.getCaptureHandle()?.handle !== handle) {
          throw new Error("녹음을 시작하려면 현재 Splice 탭을 공유해 주세요.");
        }
        if (!audioTrack) throw new Error("Chrome 공유 창에서 탭 오디오 공유를 켜 주세요.");
        const endCapture = () => stop("Splice 탭 오디오 공유가 종료됐습니다.");
        videoTrack.addEventListener("ended", endCapture, { once: true });
        audioTrack.addEventListener("ended", endCapture, { once: true });
        audioTrack.addEventListener("mute", () => {
          if (run.current) stop("Splice 탭 오디오가 끊겨 녹음을 중지했습니다.");
        });
        videoTrack.addEventListener("capturehandlechange", () => {
          if (videoTrack.getCaptureHandle()?.handle !== handle) endCapture();
        });
        stream = new MediaStream([audioTrack]);
      }
      const liveTable = document.getElementById(tableId);
      const playing = liveTable && sampleRows(liveTable).map(({ row }) => playbackButton(row)).find(isPlaying);
      const footer = document.querySelector(footerToggle);
      if (!playing && isPlaying(footer)) footer.click();
      playing?.click();

      for (let index = offset; index < allSamples.length; index++) {
        signal.throwIfAborted();
        if (savedIndices.has(index)) {
          skipped += 1;
          continue;
        }

        const sample = allSamples[index];
        const metadata = { ...metadataList[index], source_page: run.url };
        startIndex = index;
        showSelection(allSamples);
        showState(detecting ? "detecting" : "recording", `${allSamples.length}개 중 ${index + 1}번째 샘플`);
        run.current = sample;
        let data;
        try {
          const blob = await captureSample(run, sample, metadata, stream);
          data = await recordingData(blob);
        } catch (error) {
          signal.throwIfAborted();
          failed += 1;
          lastFailure = `${sample.name} · ${error.message}`;
          continue;
        } finally {
          if (!signal.aborted && (detecting || !data)) stopSplicePreview(run);
          run.current = null;
        }

        signal.throwIfAborted();
        if (audioTrack && (audioTrack.readyState !== "live" || audioTrack.muted)) {
          throw new Error("탭 오디오가 끊겨 녹음을 저장하지 않았습니다.");
        }
        showState("saving", "WAV와 메타데이터를 저장합니다.");
        const result = await chrome.runtime.sendMessage({ type: "saveSample", folderId: saved.folderId, metadata, data });
        if (!result?.ok) {
          signal.throwIfAborted();
          const reason = result?.error || "오디오와 메타데이터를 저장하지 못했습니다.";
          if (!result?.sampleError) throw new Error(reason);
          failed += 1;
          lastFailure = `${sample.name} · ${reason}`;
          continue;
        }
        for (const [rowIndex, key] of saved.keys.entries()) {
          if (key === saved.keys[index]) savedIndices.add(rowIndex);
        }
        if (location.href === run.url) showSavedStatus(allSamples, savedIndices);
        if (result.skipped) {
          skipped += 1;
        } else {
          files += 1;
        }
        if (!detecting && index + 1 < allSamples.length && !signal.aborted) await delay(gapMs);
      }
      signal.throwIfAborted();
      message = files ? `${saved.name} 폴더에 ${files}개를 저장했습니다.` : "새로 저장할 샘플이 없습니다.";
    } catch (error) {
      finalState = signal.aborted ? "stopped" : "error";
      if (requestingShare && !signal.aborted) {
        message = describeShareError(error);
        shareErrorDetail = [error.name, error.message].filter(Boolean).join(" · ");
      } else {
        message = signal.aborted ? signal.reason.message : error.message;
      }
      stop(message);
    } finally {
      capture?.getTracks().forEach((track) => track.stop());
      if (ownsHandle) navigator.mediaDevices.setCaptureHandleConfig({ permittedOrigins: [] });
      if (finalState !== "done" && files) message += ` 완료된 샘플 ${files}개는 저장했습니다.`;
      if (skipped) message += ` 중복 ${skipped}개를 건너뛰었습니다.`;
      if (failed) message += ` 저장하지 못한 샘플 ${failed}개를 건너뛰었습니다.`;
      const nextTable = document.getElementById(tableId);
      const nextSamples = nextTable ? sampleRows(nextTable) : [];
      const selected = allSamples[startIndex];
      if (location.href !== run.url) startIndex = 0;
      else if (selected && (!nextSamples[startIndex] || !sameSample(selected, nextSamples[startIndex]))) {
        const position = nextSamples.findIndex((sample) => sameSample(sample, selected));
        if (position !== -1) startIndex = position;
      }
      showState(finalState, message);
      if (shareErrorDetail || lastFailure) status.title = shareErrorDetail || lastFailure;
      queue = null;
      setRunning(false);
      syncPanel();
      void refreshSavedBadges();
      void refreshSavings();
      if (finalState === "done" && autoPageEnabled()) {
        const moved = scheduleNextPage(run.activity);
        if (moved) showState("done", `${message} 다음 페이지로 이동합니다.`);
      }
    }
  }

  function loadPanelFonts() {
    const faces = [
      ["SINE Archivo", "archivo-black", "400"],
      ["SINE Inter", "inter", "400 700"],
      ["SINE JetBrains Mono", "jetbrains-mono", "400 700"],
      ["SINE Noto Sans KR", "noto-sans-kr", "400 700"],
      ["SINE IBM Plex Sans KR", "ibm-plex-sans-kr", "700"],
    ];
    for (const [family, file, weight] of faces) {
      const url = chrome.runtime.getURL(`fonts/${file}.woff2`);
      void fetch(url).then((response) => response.arrayBuffer())
        .then((buffer) => new FontFace(family, buffer, { weight }).load())
        .then((face) => document.fonts.add(face))
        .catch(() => {});
    }
  }

  async function refreshFolderName() {
    const revision = ++folderRevision;
    const folder = await chrome.runtime.sendMessage({ type: "folderStatus" }).catch(() => null);
    if (revision !== folderRevision) return;
    folderName.textContent = folder?.ready ? folder.name : folder?.name ? "접근 허용 필요" : "폴더 선택";
    folderButton.title = folder?.name
      ? `${folder.name}${folder.ready ? "" : " · 접근을 다시 허용해야 합니다."}`
      : "저장 폴더 설정";
  }

  function syncPanel() {
    const table = document.getElementById(tableId);
    panel.hidden = !table;
    if (table && panel.nextElementSibling !== table) table.before(panel);
    if (table && !fontsRequested) {
      fontsRequested = true;
      loadPanelFonts();
      void refreshFolderName();
    }
    const pageChanged = location.href !== displayedUrl;
    const changed = table !== displayedTable || pageChanged;
    const samples = table ? sampleRows(table) : [];
    const rowsChanged = !sameList(displayedSamples, samples);
    displayedTable = table;
    displayedUrl = location.href;
    displayedSamples = samples;
    if (pageChanged && !queue) startIndex = 0;
    autoNextCheckbox.checked = localStorage.getItem(autoPageKey) === "1";

    let indicatorsMissing = false;
    for (const { row } of samples) {
      if (row.querySelector(".cell--actions") && !row.querySelector(".sine-save-status")) {
        ensureBadge(row);
        indicatorsMissing = true;
      }
    }
    if (changed || totalLabel.textContent !== ` / ${samples.length}`) {
      showProgress(samples.length ? null : 0, samples.length);
    }
    if (!queue && (changed || rowsChanged || indicatorsMissing)) void refreshSavedBadges(samples);
    if (!queue && table) {
      if (pageChanged) showState("idle", "선택한 샘플부터 시작합니다.");
      showSelection(samples);
      maybeAutoStart(samples);
    }
    if (queue && queue.url !== location.href) {
      stop(`검색 페이지가 바뀌어 ${queue.activity}을 중지했습니다.`);
    }
  }

  folderButton.addEventListener("click", async () => {
    if (queue) return;
    try {
      const result = await chrome.runtime.sendMessage({ type: "configureFolder" });
      if (!result?.ok) throw new Error(result?.error || "저장 폴더 설정을 열지 못했습니다.");
    } catch (error) {
      showState("error", error.message);
    }
  });
  window.addEventListener("focus", () => {
    if (!displayedTable) return;
    void refreshFolderName();
    if (!queue) void refreshSavedBadges();
    if (!queue) void refreshSavings();
  });
  previousButton.addEventListener("click", () => moveSelection(-1));
  nextButton.addEventListener("click", () => moveSelection(1));
  autoNextCheckbox.addEventListener("change", () => {
    localStorage.setItem(autoPageKey, autoNextCheckbox.checked ? "1" : "0");
    if (!autoNextCheckbox.checked) sessionStorage.removeItem(autoRunKey);
  });
  startButton.addEventListener("click", () => void start());
  detectButton.addEventListener("click", () => void start(true));
  stopButton.addEventListener("click", () => stop(`${queue?.activity}을 중지했습니다.`));
  document.addEventListener("click", (event) => {
    if (!queue || !event.isTrusted) return;
    const target = event.target;
    const rowPlayback = target.closest?.("button")?.closest(".cell--playback, .cell--waveform")?.closest(`#${tableId}`);
    if (rowPlayback || target.closest?.(playerTransport)) {
      stop(`Splice에서 재생을 제어해 ${queue.activity}을 중지했습니다.`, false);
    }
  }, true);
  document.addEventListener("keydown", (event) => {
    if (!queue || !event.isTrusted || !playbackKeys.has(event.key) || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.composedPath().includes(panel) || event.target.closest?.('input, textarea, select, button, [contenteditable="true"]')) return;
    stop(`Splice 재생 단축키로 ${queue.activity}을 중지했습니다.`, false);
  }, true);
  window.addEventListener("pagehide", () => {
    if (queue) stop(`페이지를 떠나 ${queue.activity}을 중지했습니다.`, false);
  });
  window.addEventListener("popstate", syncPanel);
  syncPanel();
  void refreshSavings();
  new MutationObserver(syncPanel).observe(document.body, { childList: true, subtree: true });
})();
