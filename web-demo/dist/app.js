"use strict";
const $ = id => document.getElementById(id);
$("poc-heading").textContent = "Proof of Concept (" + window.sineTracks.length + "곡)";
const labels = {Kick:"Kick", Snare:"Snare", Clap:"Clap", "Hi-hat":"Closed Hi-Hat"};
const reference = $("reference");
const sample = new class extends EventTarget {
  src = "";
  paused = true;
  ended = false;
  offset = 0;
  started = 0;
  generation = 0;
  get duration() { return this.buffer?.duration ?? NaN; }
  get currentTime() {
    return this.paused ? this.offset : Math.min(this.duration, Math.max(0, waveformContext.currentTime - this.started));
  }
  set currentTime(value) { this.offset = value; this.dispatchEvent(new Event("seeked")); }
  removeAttribute() { this.src = ""; }
  load() { this.buffer = null; this.offset = 0; this.ended = false; this.dispatchEvent(new Event("emptied")); }
  pause() {
    this.offset = this.currentTime;
    this.paused = true;
    ++this.generation;
    if (this.source) { this.source.onended = null; this.source.stop(); this.source = null; }
    this.dispatchEvent(new Event("pause"));
  }
  async play() {
    const generation = ++this.generation;
    const context = audioContext();
    await context.resume();
    const buffer = await decodedAudio(this.src);
    if (generation !== this.generation) return;
    this.buffer = buffer;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    this.source = source;
    this.offset = 0;
    this.started = context.currentTime + .04;
    this.paused = false;
    this.ended = false;
    source.onended = () => {
      if (generation !== this.generation) return;
      this.offset = buffer.duration;
      this.paused = true;
      this.ended = true;
      this.source = null;
      this.dispatchEvent(new Event("ended"));
      this.onended?.();
    };
    source.start(this.started, 0);
    this.dispatchEvent(new Event("play"));
  }
}();
const songButtons = [];
const partButtons = new Map();
let track = window.sineTracks[0];
let part = "Kick";
let kind = "original";
let selection = 0;
let buttons = [];
let localFiles = new Map();
let sampleUrl;
let referenceToken = 0;
let sampleToken = 0;
let referencePath = "";
const bufferedMedia = new Map();
const previewFiles = new Map(Object.entries(window.sinePreviewFiles ?? {}));
const waveformCache = new Map();
let waveformContext;
const decodedCache = new Map();
function audioContext() {
  return waveformContext ||= new (window.AudioContext || window.webkitAudioContext)();
}
function decodedAudio(url) {
  if (!decodedCache.has(url)) {
    const pending = fetch(url).then(response => {
      if (!response.ok) throw Error("Audio unavailable");
      return response.arrayBuffer();
    }).then(bytes => audioContext().decodeAudioData(bytes));
    decodedCache.set(url, pending);
    pending.catch(() => decodedCache.delete(url));
  }
  return decodedCache.get(url);
}

async function drawSampleWave(canvas, url) {
  if (!url || !canvas.isConnected) return;
  const cached = waveformCache.get(url);
  if (cached) { paintSampleWave(canvas, cached); return; }
  try {
    const buffer = await decodedAudio(url);
    const source = buffer.getChannelData(0);
    const bins = 64;
    const peaks = Array.from({length: bins}, (_, i) => {
      const start = Math.floor(i * source.length / bins);
      const end = Math.max(start + 1, Math.floor((i + 1) * source.length / bins));
      let peak = 0;
      for (let j = start; j < end; j++) peak = Math.max(peak, Math.abs(source[j]));
      return peak;
    });
    waveformCache.set(url, peaks);
    paintSampleWave(canvas, peaks);
  } catch { canvas.hidden = true; }
}
function paintSampleWave(canvas, peaks) {
  if (!canvas.isConnected) return;
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  const scale = devicePixelRatio || 1;
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d"); ctx.setTransform(scale,0,0,scale,0,0);
  ctx.clearRect(0,0,width,height); ctx.fillStyle = "#777";
  const step = width / peaks.length;
  const active = canvas.closest("li")?.classList.contains("selected");
  const progress = active && Number.isFinite(sample.duration) ? sample.currentTime / sample.duration : 0;
  peaks.forEach((peak, i) => {
    ctx.fillStyle = i / peaks.length < progress ? "#111" : "#b4b4b4";
    const h = Math.max(1, peak * height * .9);
    ctx.fillRect(i * step, (height - h) / 2, Math.max(1, step * .68), h);
  });
}
let sampleFrame;
function refreshSampleWaves() {
  document.querySelectorAll(".sample-wave").forEach(canvas => {
    const peaks = waveformCache.get(canvas.dataset.url);
    if (peaks) paintSampleWave(canvas, peaks);
  });
}
function animateSampleWave() {
  cancelAnimationFrame(sampleFrame);
  refreshSampleWaves();
  if (!sample.paused && !sample.ended) sampleFrame = requestAnimationFrame(animateSampleWave);
}
sample.addEventListener("play", animateSampleWave);
for (const event of ["pause", "ended", "seeked", "emptied"]) sample.addEventListener(event, refreshSampleWaves);

function timecode(sec) {
  return Math.floor(sec / 60) + ":" + String(Math.floor(sec % 60)).padStart(2, "0");
}
function updateTransport() {
  const now = reference.currentTime;
  for (const channel of ["original", "drums"]) {
    const active = channel === kind;
    const label = channel === "original" ? "원곡" : "드럼 추출 오디오";
    const button = $(channel + "-play");
    const playing = active && !reference.paused;
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      (playing ? '<path d="M5 5h14v14H5z"/>' : '<path d="M8 4l12 8-12 8z"/>') + '</svg>';
    button.setAttribute("aria-label", label + (playing ? " 정지" : " 재생"));
    $(channel + "-track").classList.toggle("active", active);
    $(channel + "-time").textContent = timecode(active ? now : 0) + " / " + timecode(track.media[channel].seconds);
  }
  draw("original");
  draw("drums");
}
function draw(channel) {
  const canvas = $(channel + "-wave");
  const {width, height} = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const deviceScale = devicePixelRatio || 1;
  canvas.width = Math.round(width * deviceScale);
  canvas.height = Math.round(height * deviceScale);
  const ctx = canvas.getContext("2d");
  ctx.scale(deviceScale, deviceScale);
  const media = track.media[channel];
  const step = width / media.peaks.length;
  const progress = channel === kind ? reference.currentTime / media.seconds : 0;
  media.peaks.forEach((peak, i) => {
    const amplitude = Math.min(1, peak) * height * .46;
    ctx.fillStyle = i / media.peaks.length <= progress ? "#111" : "#606060";
    ctx.fillRect(i * step, height / 2 - amplitude, Math.max(.65, step * .73), Math.max(1, amplitude * 2));
  });
  if (channel === kind) {
    ctx.fillStyle = "#222";
    ctx.fillRect(Math.min(width - 1, width * progress), 0, 1, height);
  }
}
function playReference() {
  sample.pause();
  reference.play().catch(() => updateTransport());
}
function seekable(at) {
  for (let index = 0; index < reference.seekable.length; index++) {
    if (at >= reference.seekable.start(index) && at <= reference.seekable.end(index)) return true;
  }
  return at === 0;
}
async function seekReference(at, play, token) {
  const target = Math.max(0, Math.min(Number(at) || 0, track.media[kind].seconds));
  if (!seekable(target) && !reference.src.startsWith("blob:")) {
    const path = referencePath;
    if (!bufferedMedia.has(path)) {
      const pending = fetch(path).then(response => {
        if (!response.ok) throw Error("Audio unavailable");
        return response.blob();
      }).then(blob => URL.createObjectURL(blob));
      bufferedMedia.set(path,pending);
      pending.catch(() => bufferedMedia.delete(path));
    }
    try {
      const url = await bufferedMedia.get(path);
      if (token !== referenceToken) return;
      reference.src = url;
    } catch {
      if (token === referenceToken) $(kind + "-time").textContent = "오디오를 불러올 수 없습니다.";
      return;
    }
  }
  if (token !== referenceToken) return;
  reference.currentTime = target;
  if (play) playReference();
  updateTransport();
}
function loadReference(channel, at, play) {
  const url = track.media[channel].path;
  const token = ++referenceToken;
  kind = channel;
  if (referencePath !== url) {
    referencePath = url;
    reference.src = url;
  }
  if (at > 0) seekReference(at,play,token);
  else if (play) playReference();
  updateTransport();
}
for (const channel of ["original", "drums"]) {
  const toggleReference = () => {
    if (kind === channel) {
      if (reference.paused) playReference();
      else { reference.pause(); reference.currentTime = 0; }
    } else loadReference(channel, reference.currentTime, true);
  };
  $(channel + "-play").onclick = event => {
    // Redrawing the button replaces its SVG before the click reaches the track.
    event.stopPropagation();
    toggleReference();
  };
  $(channel + "-track").onclick = event => {
    if (!event.target.closest("canvas,button")) toggleReference();
  };
  $(channel + "-wave").onclick = event => {
    const at = track.media[channel].seconds * event.offsetX / event.currentTarget.clientWidth;
    loadReference(channel, at, !reference.paused);
  };
}
for (const event of ["loadedmetadata","timeupdate","play","pause","ended"]) reference.addEventListener(event, updateTransport);
new ResizeObserver(updateTransport).observe($("original-wave"));

function candidateFile(candidate) {
  const options = localFiles.get(candidate.name.toLowerCase()) || [];
  const qualified = options.find(file => file.webkitRelativePath.endsWith("/" + candidate.file));
  return qualified || (options.length === 1 ? options[0] : null);
}
function stopSample() {
  ++sampleToken;
  sample.pause();
  sample.removeAttribute("src");
  sample.load();
  if (sampleUrl) URL.revokeObjectURL(sampleUrl);
  sampleUrl = undefined;
}
function selectCandidate(index, play, visit = false) {
  const results = track.parts[part].candidates;
  if (index < 0 || index >= results.length) return;
  buttons[selection]?.setAttribute("aria-pressed","false");
  buttons[selection]?.closest("li").classList.remove("selected");
  selection = index;
  buttons[index].setAttribute("aria-pressed","true");
  buttons[index].closest("li").classList.add("selected");
  const candidate = results[index];
  const file = candidateFile(candidate);
  const staticPreview = previewFiles.get(candidate.file);
  stopSample();
  $("sample-state").textContent = file || staticPreview ? candidate.pack : "탭하면 Splice 미리듣기가 열립니다.";
  if (!play) return;
  if (!file && !staticPreview) {
    if (visit) window.open(candidate.source,"_blank","noopener,noreferrer");
    return;
  }
  reference.pause();
  if (file) sampleUrl = URL.createObjectURL(file);
  sample.src = sampleUrl || staticPreview;
  const token = sampleToken;
  $("sample-state").textContent = "불러오는 중 · " + candidate.pack;
  sample.play().then(() => {
    if (token === sampleToken && !sample.paused) $("sample-state").textContent = "재생 중 · " + candidate.pack;
  }).catch(() => {
    if (token === sampleToken) $("sample-state").textContent = "이 브라우저에서 해당 파일을 재생할 수 없습니다.";
  });
}
sample.onended = () => { $("sample-state").textContent = "재생 완료 · 다시 클릭하여 듣기"; };
function updateSampleIcons() {
  buttons.forEach((button, index) => {
    const playing = index === selection && !sample.paused && !sample.ended;
    button.querySelector(".playmark").textContent = playing ? "■" : "▶";
    button.setAttribute("aria-label", (playing ? "정지 · " : "재생 · ") + track.parts[part].candidates[index].name);
  });
}
for (const event of ["play", "pause", "ended", "emptied", "error"]) sample.addEventListener(event, updateSampleIcons);
function toggleCandidate(index) {
  if (index === selection && !sample.paused && !sample.ended) {
    sample.pause();
    sample.currentTime = 0;
    $("sample-state").textContent = "재생 정지 · 다시 클릭하여 듣기";
    return;
  }
  selectCandidate(index, true, true);
}

function moveCandidate(step, focus = false) {
  const next = selection + step;
  if (next < 0 || next >= buttons.length) return;
  selectCandidate(next,true);
  if (focus) buttons[next].focus({preventScroll:true});
  buttons[next].scrollIntoView({block:"nearest",inline:"nearest"});
}

const auditionCard = $("results");
let swipe;
auditionCard.addEventListener("pointerdown",event => {
  if (event.pointerType === "touch" && !event.target.closest("button")) {
    swipe = {pointer:event.pointerId,x:event.clientX,y:event.clientY};
  }
});
auditionCard.addEventListener("pointerup",event => {
  if (swipe?.pointer !== event.pointerId) return;
  const horizontal = event.clientX - swipe.x;
  const vertical = event.clientY - swipe.y;
  swipe = undefined;
  if (Math.abs(horizontal) >= 36 && Math.abs(horizontal) > 1.4 * Math.abs(vertical)) {
    moveCandidate(horizontal < 0 ? 1 : -1);
  }
});
auditionCard.addEventListener("pointercancel",() => { swipe = undefined; });

function renderResults() {
  const rows = track.parts[part];
  $("count").textContent = "상위 " + rows.candidates.length + "개 · 전체 " + rows.count.toLocaleString("ko-KR") + "개";
  const elements = [];
  buttons = rows.candidates.map((candidate,index) => {
    const row = document.createElement("li");
    row.className = "result";
    const rank = document.createElement("span");
    rank.className = "rank";
    rank.textContent = String(candidate.rank).padStart(2,"0");
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-pressed","false");
    const mark = document.createElement("span");
    mark.className = "playmark";
    mark.textContent = "▶";
    mark.setAttribute("aria-hidden","true");
    const identity = document.createElement("span");
    const name = document.createElement("strong");
    name.className = "filename";
    name.textContent = candidate.name;
    const pack = document.createElement("small");
    pack.className = "pack";
    pack.textContent = candidate.pack;
    identity.append(name,pack);
    const tags = document.createElement("small");
    tags.className = "tags";
    tags.textContent = (candidate.tags || []).join("  ·  ");
    identity.append(tags);
    button.append(mark,identity);
    button.onclick = () => toggleCandidate(index);
    const wave = document.createElement("canvas");
    wave.className = "sample-wave";
    wave.setAttribute("aria-label", candidate.name + " 파형");
    const staticPreview = previewFiles.get(candidate.file);
    wave.dataset.url = staticPreview || "";
    const link = document.createElement("a");
    link.href = candidate.source;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.className = "source-link";
    link.title = "Open sample on Splice";
    link.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6m0-6L10 14M10 4H4v16h16v-6"/></svg>';
    link.setAttribute("aria-label",candidate.name + " Splice 미리듣기");
    const type = document.createElement("span");
    type.className = "sample-type";
    type.title = candidate.sampleType === "loop" ? "Loop" : candidate.sampleType === "one-shot" ? "One-shot" : "Unknown type";
    type.setAttribute("aria-label", type.title);
    type.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      (candidate.sampleType === "loop" ? '<path d="M4 8h13l-3-3m6 11H7l3 3M4 8v5m16 3v-5"/>' : '<path d="M4 10v4m4-7v10m4-14v18m4-14v10m4-7v4"/>') + '</svg>';
    const duration = document.createElement("span");
    duration.className = "sample-time";
    duration.textContent = Number.isFinite(candidate.duration) ? (candidate.duration < 1 ? candidate.duration.toFixed(2) + "s" : timecode(candidate.duration)) : "—";
    const key = document.createElement("span");
    key.className = "sample-key";
    key.textContent = candidate.key || "—";
    const bpm = document.createElement("span");
    bpm.className = "sample-bpm";
    bpm.textContent = candidate.bpm || "—";
    const cover = document.createElement("a");
    cover.className = "pack-cover";
    cover.href = candidate.packUrl || candidate.source;
    cover.dataset.tooltip = candidate.pack;
    cover.setAttribute("aria-label", candidate.pack + " 팩 열기");
    cover.target = "_blank";
    cover.rel = "noopener noreferrer";
    if (candidate.packCover) {
      const image = document.createElement("img");
      image.src = candidate.packCover;
      image.alt = candidate.pack;
      image.width = 34;
      image.height = 34;
      image.loading = "lazy";
      cover.append(image);
    } else cover.textContent = "♪";
    row.append(rank,cover,type,button,wave,duration,key,bpm,link);
    if (staticPreview) drawSampleWave(wave, staticPreview);
    row.addEventListener("click",event => {
      if (!event.target.closest("a,button")) toggleCandidate(index);
    });
    elements.push(row);
    return button;
  });
  $("results").replaceChildren(...elements);
  requestAnimationFrame(() => {
    rows.candidates.forEach((candidate, index) => {
      drawSampleWave(elements[index].querySelector("canvas"), previewFiles.get(candidate.file));
    });
  });
  selection = Math.min(selection, buttons.length - 1);
  if (selection >= 0) selectCandidate(selection,false);
}
for (const item of window.sineTracks) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "song";
  const title = document.createElement("strong");
  title.textContent = item.title;
  const version = document.createElement("span");
  version.textContent = item.version;
  button.append(title,version);
  button.setAttribute("aria-pressed", String(item === track));
  button.onclick = () => {
    if (track === item) return;
    track = item;
    for (const other of songButtons) other.setAttribute("aria-pressed",String(other === button));
    selection = 0;
    loadReference("original",0,false);
    renderResults();
  };
  songButtons.push(button);
  $("songs").append(button);
}
for (const [value,label] of Object.entries(labels)) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.setAttribute("aria-pressed",String(part === value));
  button.onclick = () => {
    if (part === value) return;
    part = value;
    for (const [key,node] of partButtons) node.setAttribute("aria-pressed",String(key === value));
    selection = 0;
    renderResults();
  };
  partButtons.set(value,button);
  $("parts").append(button);
}
document.addEventListener("keydown",event => {
  const directions = {ArrowUp:-1,ArrowDown:1};
  if (!["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(event.key) ||
      event.target.closest?.("input,select,textarea,a") ||
      event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.target.closest?.(".left") && event.key.startsWith("Arrow")) return;
  event.preventDefault();
  if (event.key === "ArrowLeft") selectCandidate(selection,true);
  else if (event.key !== "ArrowRight") moveCandidate(directions[event.key],true);
});
loadReference("original",0,false);
renderResults();
