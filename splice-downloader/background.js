const offscreenPath = "offscreen.html";
let openingOffscreen;

async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL(offscreenPath)],
  });
  if (!contexts.length) {
    openingOffscreen ??= chrome.offscreen.createDocument({
      url: offscreenPath,
      reasons: ["BLOBS"],
      justification: "Convert recordings to WAV and write them to the folder selected in SINE.",
    }).finally(() => { openingOffscreen = null; });
    await openingOffscreen;
  }
}

async function openFolderSettings() {
  await ensureOffscreen();
  await chrome.tabs.create({ url: chrome.runtime.getURL("folder.html") });
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const fromSplice = sender.frameId === 0 &&
    /^https:\/\/(?:www\.)?splice\.com\//.test(sender.url || "");
  if (!fromSplice) return false;
  if (!["configureFolder", "folderStatus", "findSavedSamples", "countSavedSamples", "saveSample"].includes(message.type)) return false;
  const task = message.type === "configureFolder"
    ? openFolderSettings()
    : ensureOffscreen().then(() => chrome.runtime.sendMessage({ ...message, target: "recorder" }));
  task.then(reply, (error) => reply({ ok: false, error: error.message }));
  return true;
});
