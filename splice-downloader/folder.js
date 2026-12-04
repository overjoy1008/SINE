import { readFolder, saveFolder } from "./folder-store.js";

const choose = document.getElementById("choose");
const allow = document.getElementById("allow");
const status = document.getElementById("status");
const options = { mode: "readwrite" };
let selected;

async function showFolder() {
  if (!selected) {
    status.textContent = "선택한 폴더가 없습니다.";
    return;
  }
  const ready = await selected.handle.queryPermission(options) === "granted";
  allow.hidden = ready;
  status.textContent = ready
    ? `저장 폴더: ${selected.handle.name} · Splice 탭으로 돌아가 녹음을 시작하세요.`
    : `저장 폴더: ${selected.handle.name} · 접근을 다시 허용해 주세요.`;
}

choose.addEventListener("click", async () => {
  choose.disabled = true;
  allow.disabled = true;
  try {
    const handle = await window.showDirectoryPicker({ ...options, id: "sine-recordings", startIn: "downloads" });
    selected = await saveFolder(handle);
    await showFolder();
  } catch (error) {
    if (error.name !== "AbortError") status.textContent = `폴더를 선택하지 못했습니다. ${error.message}`;
  } finally {
    choose.disabled = false;
    allow.disabled = false;
  }
});

allow.addEventListener("click", async () => {
  try {
    await selected.handle.requestPermission(options);
    await showFolder();
  } catch (error) {
    status.textContent = `폴더 접근을 허용하지 못했습니다. ${error.message}`;
  }
});

try {
  selected = await readFolder();
  await showFolder();
} catch (error) {
  status.textContent = `저장 폴더를 확인하지 못했습니다. ${error.message}`;
} finally {
  choose.disabled = false;
}
