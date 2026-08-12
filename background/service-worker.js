const tabSessions = new Map();
const DECART_API_BASE = "https://api.decart.ai";
const DEFAULT_MODEL = "lucy-2.5";

// Remove facial identity before we analyze the hairstyle. A real face in the reference makes
// downstream prompt analysis drift toward character swap even when realtime is text-only.
const HAIR_EXTRACTION_PROMPT =
  "Replace the person's face and skin with a smooth featureless light-gray mannequin head with no eyes, nose, mouth, eyebrows, or skin texture. Keep every strand of the hairstyle exactly as it appears in the photo: identical length, cut, layers, curls or waves, parting, fringe, hairline, volume, and color, covering the same areas of the head and neck. Do not shorten, straighten, recolor, or restyle the hair in any way. Plain white background, remove clothing and body below the neck.";

function loadBootstrapKey() {
  try {
    importScripts("bootstrap-key.js");
  } catch (error) {
    // Optional local secrets file.
  }
}

async function ensureApiKeySeeded() {
  const existing = await chrome.storage.local.get(["decartApiKey"]);
  if (existing.decartApiKey) {
    return existing.decartApiKey;
  }

  const bootstrapKey =
    typeof self.__HAIRSWAP_DECART_API_KEY__ === "string"
      ? self.__HAIRSWAP_DECART_API_KEY__.trim()
      : "";

  if (bootstrapKey.startsWith("dct_")) {
    await chrome.storage.local.set({ decartApiKey: bootstrapKey });
    return bootstrapKey;
  }

  return null;
}

async function getApiKey() {
  const seeded = await ensureApiKeySeeded();
  if (seeded) {
    return seeded;
  }
  const result = await chrome.storage.local.get(["decartApiKey"]);
  return result.decartApiKey || null;
}

async function createClientToken() {
  const apiKey = await getApiKey();
  if (!apiKey) {
    throw new Error(
      "Decart API key missing. Open HairSwap extension options and paste your dct_ key."
    );
  }

  const response = await fetch(`${DECART_API_BASE}/v1/client/tokens`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({
      expiresIn: 600,
      allowedModels: [DEFAULT_MODEL, "lucy-latest", "lucy-vton-latest"],
    }),
  });

  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch (error) {
    payload = { raw: text };
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error(
        "Decart API key is invalid or expired. Open HairSwap Settings and paste a new dct_ key."
      );
    }
    throw new Error(
      (payload && (payload.error || payload.message || payload.detail)) ||
        `Decart token request failed (${response.status})`
    );
  }

  if (!payload?.apiKey) {
    throw new Error("Decart token response did not include apiKey.");
  }

  return {
    apiKey: payload.apiKey,
    expiresAt: payload.expiresAt || null,
    model: DEFAULT_MODEL,
  };
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function extractHairReference(payload) {
  const apiKey = await getApiKey();
  if (!apiKey) {
    throw new Error(
      "Decart API key missing. Open HairSwap extension options and paste your dct_ key."
    );
  }

  let inputBlob = null;
  if (payload?.dataUrl) {
    inputBlob = await (await fetch(payload.dataUrl)).blob();
  } else if (payload?.url) {
    const response = await fetch(payload.url);
    if (!response.ok) {
      throw new Error(`Unable to download reference image (HTTP ${response.status}).`);
    }
    inputBlob = await response.blob();
  }

  if (!inputBlob) {
    throw new Error("No reference image provided for hair extraction.");
  }

  const form = new FormData();
  form.append("data", inputBlob, "reference.jpg");
  form.append("prompt", HAIR_EXTRACTION_PROMPT);
  form.append("enhance_prompt", "false");
  form.append("resolution", "720p");

  const response = await fetch(`${DECART_API_BASE}/v1/generate/lucy-image-2`, {
    method: "POST",
    headers: { "x-api-key": apiKey },
    body: form,
  });

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error(
        "Decart API key is invalid or expired. Open HairSwap Settings and paste a new dct_ key."
      );
    }
    const text = await response.text().catch(() => "");
    throw new Error(`Hair extraction failed (${response.status}). ${text.slice(0, 200)}`);
  }

  const resultBlob = await response.blob();
  const base64 = arrayBufferToBase64(await resultBlob.arrayBuffer());
  return `data:${resultBlob.type || "image/png"};base64,${base64}`;
}

loadBootstrapKey();

chrome.runtime.onInstalled.addListener(() => {
  console.log("[HairSwap] Extension installed");
  ensureApiKeySeeded().catch((error) => {
    console.warn("[HairSwap] Unable to seed API key", error);
  });
});

chrome.runtime.onStartup.addListener(() => {
  ensureApiKeySeeded().catch((error) => {
    console.warn("[HairSwap] Unable to seed API key on startup", error);
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender?.tab?.id;

  if (message?.type === "ping") {
    sendResponse({ ok: true, from: "background" });
    return false;
  }

  if (message?.type === "extract-hair-reference") {
    extractHairReference(message.payload)
      .then((dataUrl) => sendResponse({ ok: true, dataUrl }))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error?.message || String(error),
        })
      );
    return true;
  }

  if (message?.type === "create-decart-token") {
    createClientToken()
      .then((token) => sendResponse({ ok: true, ...token }))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error?.message || String(error),
        })
      );
    return true;
  }

  if (message?.type === "verify-decart-api") {
    createClientToken()
      .then((token) =>
        sendResponse({
          ok: true,
          configured: true,
          model: DEFAULT_MODEL,
          expiresAt: token.expiresAt || null,
        })
      )
      .catch((error) =>
        sendResponse({
          ok: false,
          configured: Boolean(error?.message && !/missing/i.test(error.message)),
          model: DEFAULT_MODEL,
          error: error?.message || String(error),
        })
      );
    return true;
  }

  if (message?.type === "get-decart-config") {
    getApiKey()
      .then((apiKey) =>
        sendResponse({
          ok: Boolean(apiKey),
          configured: Boolean(apiKey),
          model: DEFAULT_MODEL,
        })
      )
      .catch((error) =>
        sendResponse({
          ok: false,
          configured: false,
          error: error?.message || String(error),
        })
      );
    return true;
  }

  if (message?.type === "runtime-state") {
    if (typeof tabId === "number") {
      tabSessions.set(tabId, {
        ...(tabSessions.get(tabId) || {}),
        runtime: message.payload,
      });
    }
    sendResponse({ received: true });
    return false;
  }

  if (message?.type === "hairstyle-selected") {
    if (typeof tabId === "number") {
      tabSessions.set(tabId, {
        ...(tabSessions.get(tabId) || {}),
        latestSelection: message.payload,
      });
    }
    console.log("[HairSwap] Hairstyle selected", {
      page: sender?.tab?.url,
      payload: message.payload,
    });
    sendResponse({ received: true });
    return false;
  }

  if (message?.type === "get-session-state") {
    sendResponse({
      ok: true,
      session: typeof tabId === "number" ? tabSessions.get(tabId) || null : null,
    });
    return false;
  }

  return false;
});
