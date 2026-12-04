import { readFolder } from "./folder-store.js";
import { decodeWav } from "./recording.js";
import { sampleFileParts } from "./sample-path.js";

const pendingSaves = new Map();
const oldRunName = /^\d{4}-\d{2}-\d{2}T(?:\d{2}-){3}\d{3}Z-[\da-f]{8}$/;

async function folderStatus() {
  const folder = await readFolder();
  const ready = Boolean(folder && await folder.handle.queryPermission({ mode: "readwrite" }) === "granted");
  return { ready, name: folder?.handle.name };
}

async function requireFolder() {
  const folder = await readFolder();
  if (!folder) throw new Error("저장 폴더를 먼저 선택해 주세요.");
  if (await folder.handle.queryPermission({ mode: "readwrite" }) !== "granted") {
    throw new Error("저장 폴더에서 접근을 다시 허용해 주세요.");
  }
  return folder;
}

async function childFolder(parent, name) {
  try {
    return await parent.getDirectoryHandle(name);
  } catch (error) {
    if (error.name !== "NotFoundError" && error.name !== "TypeMismatchError") throw error;
    return null;
  }
}

async function readFile(directory, name) {
  try {
    return await (await directory.getFileHandle(name)).getFile();
  } catch (error) {
    if (error.name !== "NotFoundError") throw error;
    return null;
  }
}

async function hasSavedNotes(directory, base) {
  if (!directory) return false;
  try {
    await directory.getFileHandle(base + ".json");
    return true;
  } catch (error) {
    if (error.name === "NotFoundError" || error.name === "TypeMismatchError") return false;
    throw error;
  }
}

async function* legacyPackFolders(runs, pack) {
  for (const run of runs) {
    const directory = await childFolder(run, pack);
    if (!directory) continue;
    yield directory;
    for await (const entry of directory.values()) {
      if (entry.kind === "directory" && /^duplicate-\d+$/.test(entry.name)) yield entry;
    }
  }
}

async function findSavedSamples(samples) {
  const { id, handle } = await requireFolder();
  const oldRuns = [];
  for await (const entry of handle.values()) {
    if (entry.kind === "directory" && oldRunName.test(entry.name)) oldRuns.push(entry);
  }

  const byPack = new Map();
  function foldersForPack(pack) {
    let legacy;
    return {
      direct: childFolder(handle, pack),
      legacy() {
        legacy ??= (async () => {
          const folders = [];
          for await (const directory of legacyPackFolders(oldRuns, pack)) folders.push(directory);
          return folders;
        })();
        return legacy;
      },
    };
  }

  const targets = samples.map(sampleFileParts);
  const decisions = await Promise.all(targets.map(async ({ pack, base }) => {
    if (!byPack.has(pack)) byPack.set(pack, foldersForPack(pack));
    const folders = byPack.get(pack);
    if (await hasSavedNotes(await folders.direct, base)) return true;
    for (const directory of await folders.legacy()) {
      if (await hasSavedNotes(directory, base)) return true;
    }
    return false;
  }));
  const indices = decisions.flatMap((saved, index) => saved ? [index] : []);
  const keys = targets.map(({ pack, base }) => JSON.stringify([pack, base]));
  return { indices, keys, folderId: id, name: handle.name };
}

async function countSavedSamples() {
  const { handle } = await requireFolder();
  async function count(directory) {
    let total = 0;
    for await (const entry of directory.values()) {
      if (entry.kind === "file" && entry.name.toLowerCase().endsWith(".json")) total += 1;
      if (entry.kind === "directory") total += await count(entry);
    }
    return total;
  }
  return { count: await count(handle), name: handle.name };
}

async function writeFile(directory, name, blob, previousFile) {
  const file = await directory.getFileHandle(name, { create: true });
  let stream;
  try {
    stream = await file.createWritable();
    await stream.write(blob);
    await stream.close();
  } catch (error) {
    await stream?.abort().catch(() => {});
    if (!previousFile) await removeNewFile(directory, name);
    throw error;
  }
}

async function removeNewFile(directory, name) {
  try {
    await directory.removeEntry(name);
  } catch (error) {
    if (error.name !== "NotFoundError") {
      throw new DOMException(`저장 실패 후 ${name} 파일을 정리하지 못했습니다.`, "InvalidStateError");
    }
  }
}

async function saveSample({ data, metadata, folderId }) {
  const { handle, id } = await requireFolder();
  if (id !== folderId) throw new Error("저장 폴더가 바뀌었습니다. 다시 시작해 주세요.");

  const { base, pack } = sampleFileParts(metadata);
  const key = JSON.stringify([id, pack, base]);
  const previous = pendingSaves.get(key);
  const task = (async () => {
    if (previous) await previous.catch(() => {});
    const audioFile = base + ".wav";
    const notesFile = base + ".json";
    try {
      const directory = await handle.getDirectoryHandle(pack, { create: true });
      if (await hasSavedNotes(directory, base)) return { skipped: true };
      const oldAudio = await readFile(directory, audioFile);

      const recording = await fetch(data).then((response) => response.blob());
      const fromPreview = metadata.capture_method === "decoded-preview";
      if (fromPreview && !sineWav.isPreviewBlob(recording)) {
        throw new Error("감지된 미리 듣기 WAV가 비어 있거나 크기 제한을 넘었습니다.");
      }
      const wav = fromPreview ? recording : await decodeWav(recording);
      const audioInfo = await sineWav.readInfo(wav);
      const notesMetadata = { ...metadata, audio_file: audioFile, ...audioInfo };
      if (fromPreview) notesMetadata.preview_duration_seconds = Number(audioInfo.duration_seconds.toFixed(3));
      const notes = new Blob([JSON.stringify(notesMetadata, null, 2) + "\n"], { type: "application/json" });
      const backup = oldAudio && await oldAudio.arrayBuffer();
      await writeFile(directory, audioFile, wav, oldAudio);

      try {
        await writeFile(directory, notesFile, notes, null);
      } catch (error) {
        if (backup) {
          await writeFile(directory, audioFile, backup, oldAudio).catch(() => {
            throw new DOMException(`저장 실패 후 기존 ${audioFile} 파일을 복원하지 못했습니다.`, "InvalidStateError");
          });
        } else await removeNewFile(directory, audioFile);
        throw error;
      }
      return {};
    } catch (error) {
      if (["NotAllowedError", "SecurityError", "QuotaExceededError", "InvalidStateError"].includes(error.name)) throw error;
      return { ok: false, sampleError: true, error: error.message };
    }
  })();

  pendingSaves.set(key, task);
  try {
    return await task;
  } finally {
    if (pendingSaves.get(key) === task) pendingSaves.delete(key);
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.target !== "recorder" || sender.tab) return false;
  let task;
  if (message.type === "folderStatus") task = folderStatus();
  if (message.type === "findSavedSamples") task = findSavedSamples(message.samples);
  if (message.type === "countSavedSamples") task = countSavedSamples();
  if (message.type === "saveSample") task = saveSample(message);
  if (!task) return false;
  task.then(
    (result) => reply({ ok: true, ...result }),
    (error) => reply({ ok: false, error: error.message }),
  );
  return true;
});
