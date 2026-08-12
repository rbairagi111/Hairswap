(function initHairSwapBridge() {
  if (window.__hairswapBridgeLoaded) {
    return;
  }
  window.__hairswapBridgeLoaded = true;

  const REFRESH_MESSAGE =
    "HairSwap was updated. Refresh this page (⌘R / Ctrl+R) to continue.";

  function isContextInvalidatedError(message) {
    return /extension context invalidated/i.test(message || "");
  }

  function isValid() {
    try {
      return Boolean(chrome?.runtime?.id);
    } catch (error) {
      return false;
    }
  }

  function normalizeError(error) {
    const message =
      typeof error === "string"
        ? error
        : error?.message || String(error || "Unknown extension error");
    if (isContextInvalidatedError(message)) {
      return new Error(REFRESH_MESSAGE);
    }
    return error instanceof Error ? error : new Error(message);
  }

  function sendMessage(message) {
    return new Promise((resolve, reject) => {
      if (!isValid()) {
        reject(new Error(REFRESH_MESSAGE));
        return;
      }

      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) {
            reject(normalizeError(chrome.runtime.lastError.message));
            return;
          }
          resolve(response);
        });
      } catch (error) {
        reject(normalizeError(error));
      }
    });
  }

  function getAssetUrl(relativePath) {
    try {
      if (!isValid()) {
        return null;
      }
      return chrome.runtime.getURL(relativePath);
    } catch (error) {
      return null;
    }
  }

  function readLocalStorage(keys) {
    return new Promise((resolve, reject) => {
      if (!isValid()) {
        reject(new Error(REFRESH_MESSAGE));
        return;
      }

      try {
        chrome.storage.local.get(keys, (result) => {
          if (chrome.runtime.lastError) {
            reject(normalizeError(chrome.runtime.lastError.message));
            return;
          }
          resolve(result || {});
        });
      } catch (error) {
        reject(normalizeError(error));
      }
    });
  }

  window.HairSwapBridge = {
    REFRESH_MESSAGE,
    isValid,
    sendMessage,
    getAssetUrl,
    readLocalStorage,
    normalizeError,
  };
})();
