(function initHairSwapOptions() {
  const apiKeyInput = document.getElementById("apiKey");
  const hairPromptInput = document.getElementById("hairPrompt");
  const useCustomHairPromptInput = document.getElementById("useCustomHairPrompt");
  const saveButton = document.getElementById("save");
  const status = document.getElementById("status");

  function setStatus(message, kind) {
    status.textContent = message;
    status.className = kind || "";
  }

  chrome.storage.local.get(["decartApiKey", "hairPrompt", "useCustomHairPrompt"], (result) => {
    if (result.decartApiKey) {
      apiKeyInput.value = result.decartApiKey;
      setStatus("Settings loaded from local storage.", "ok");
    }
    if (result.hairPrompt) {
      hairPromptInput.value = result.hairPrompt;
    }
    useCustomHairPromptInput.checked = Boolean(result.useCustomHairPrompt);
  });

  saveButton.addEventListener("click", async () => {
    const apiKey = String(apiKeyInput.value || "").trim();
    if (!apiKey.startsWith("dct_")) {
      setStatus("Enter a valid Decart API key starting with dct_.", "err");
      return;
    }

    saveButton.disabled = true;
    setStatus("Saving and verifying API key...", "");

    chrome.storage.local.set(
      {
        decartApiKey: apiKey,
        hairPrompt: String(hairPromptInput.value || "").trim(),
        useCustomHairPrompt: Boolean(useCustomHairPromptInput.checked),
      },
      async () => {
        if (chrome.runtime.lastError) {
          saveButton.disabled = false;
          setStatus(chrome.runtime.lastError.message, "err");
          return;
        }

        try {
          const response = await chrome.runtime.sendMessage({ type: "verify-decart-api" });
          if (!response?.ok) {
            setStatus(
              response?.error ||
                "Key saved but Decart rejected it. Paste a valid dct_ key from your Decart dashboard.",
              "err"
            );
            saveButton.disabled = false;
            return;
          }

          setStatus("API key verified and saved. Refresh any open pages, then try again.", "ok");
        } catch (error) {
          setStatus(error?.message || "Unable to verify API key.", "err");
        } finally {
          saveButton.disabled = false;
        }
      }
    );
  });
})();
