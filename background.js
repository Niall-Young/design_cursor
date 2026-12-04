const CHAT_CONTEXT_PICKER_VERSION = chrome.runtime.getManifest().version;
const CONTENT_SCRIPTS = [
  "content/00-bootstrap.js",
  "content/10-ui.js",
  "content/20-core.js",
  "content/30-selection-layout.js",
  "content/40-adjust.js",
  "content/50-runtime.js"
];

async function withActiveTab(callback) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) await callback(tab.id);
}

function sendToggleMessage(tabId) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, { type: "CHAT_CONTEXT_PICKER_TOGGLE" }, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve();
    });
  });
}

async function patchLoadedPicker(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    args: [CHAT_CONTEXT_PICKER_VERSION],
    func: (version) => {
      window.__chatContextPickerVersion = version;
      const styleId = "chat-context-picker-runtime-patch-style";
      if (!document.getElementById(styleId)) {
        const style = document.createElement("style");
        style.id = styleId;
        style.textContent = '[data-chat-context-picker-ui="true"][style*="z-index: 2147483645"],[data-chat-context-picker-ui="true"][style*="z-index:2147483645"]{display:none!important;}';
        document.documentElement.appendChild(style);
      }

      const safeRun = (fn) => { try { fn(); } catch {} };
      const getMirrors = () => [...document.querySelectorAll('[data-chat-context-picker-ui="true"]')].filter(
        (el) => el instanceof HTMLElement && el.style.zIndex === "2147483645"
      );
      const cleanupMirrors = () => {
        safeRun(() => { if (typeof endHoverLock === "function") endHoverLock(); });
        safeRun(() => { if (typeof clearHoverLockSnapshot === "function") clearHoverLockSnapshot(); });
        getMirrors().forEach((el) => el.remove());
        safeRun(() => {
          if (typeof state === "object" && state) {
            [state.adjustTarget, state.hoveredTarget, state.hoveredSelectedTarget, ...(state.selectedTargets || [])]
              .forEach((target) => { if (target) target.adjustPreserveMirror = null; });
          }
        });
      };

      cleanupMirrors();
      safeRun(() => { createHoverLockMirror = () => null; });
      safeRun(() => { createHoverLockMirrorEntry = () => null; });
      safeRun(() => { getHoverLockFloatingMirrorCandidates = () => []; });
      safeRun(() => { prepareHoverLockSnapshot = () => cleanupMirrors(); });

      return {
        loaded: Boolean(window.__chatContextPickerLoaded),
        version: window.__chatContextPickerVersion,
        mirrorCount: getMirrors().length
      };
    }
  });
}

async function ensurePickerInjected(tabId) {
  const [{ result: status }] = await chrome.scripting.executeScript({
    target: { tabId },
    args: [CHAT_CONTEXT_PICKER_VERSION],
    func: (version) => ({
      loaded: Boolean(window.__chatContextPickerLoaded),
      version: window.__chatContextPickerVersion || null,
      expectedVersion: version
    })
  });

  if (!status?.loaded) {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ["content.css"] });
    await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_SCRIPTS });
  }
  await patchLoadedPicker(tabId);
}

async function togglePickerOnActiveTab(tabId) {
  try {
    await ensurePickerInjected(tabId);
    await sendToggleMessage(tabId);
  } catch (injectionError) {
    // Injection is expected to fail on internal browser pages where extensions cannot run.
    console.warn("Failed to inject Design Cursor into the active tab.", injectionError);
  }
}

chrome.action.onClicked.addListener(() => withActiveTab(togglePickerOnActiveTab));
chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-picker") return withActiveTab(togglePickerOnActiveTab);
});
