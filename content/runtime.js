(function initHairSwapRuntime() {
  if (window.__hairswapRuntimeLoaded) {
    return;
  }
  window.__hairswapRuntimeLoaded = true;

  const PHASES = {
    IDLE: "idle",
    CAMERA_READY: "camera-ready",
    STYLE_SELECTED: "style-selected",
    READY_TO_CONNECT: "ready-to-connect",
    APPLYING: "applying",
    LIVE: "live",
    ERROR: "error",
  };

  function getDefaultResultState() {
    return {
      status: "idle",
      message: "Select a hairstyle image to start.",
      startedAt: null,
      completedAt: null,
      mock: false,
    };
  }

  const state = {
    phase: PHASES.IDLE,
    updatedAt: new Date().toISOString(),
    camera: {
      enabled: false,
      stream: null,
      width: null,
      height: null,
      deviceId: null,
      label: null,
      error: null,
    },
    selection: null,
    latestFrame: null,
    result: getDefaultResultState(),
    lastReason: "init",
  };

  let videoElement = null;

  const REFERENCE_WIDTH = 1280;
  const REFERENCE_HEIGHT = 720;

  function nowIso() {
    return new Date().toISOString();
  }

  function emitState(reason) {
    state.updatedAt = nowIso();
    state.lastReason = reason;
    const snapshot = getSerializableState();
    window.dispatchEvent(
      new CustomEvent("hairswap:runtime-state", {
        detail: snapshot,
      })
    );
    syncToBackground(reason, snapshot);
  }

  function computePhase() {
    if (state.camera.error || state.result.status === "error") {
      return PHASES.ERROR;
    }
    if (state.result.status === "loading" || state.result.status === "applying") {
      return PHASES.APPLYING;
    }
    if (state.result.status === "live") {
      return PHASES.LIVE;
    }
    if (state.camera.enabled && state.selection) {
      return PHASES.READY_TO_CONNECT;
    }
    if (state.camera.enabled) {
      return PHASES.CAMERA_READY;
    }
    if (state.selection) {
      return PHASES.STYLE_SELECTED;
    }
    return PHASES.IDLE;
  }

  function refreshPhase(reason) {
    state.phase = computePhase();
    emitState(reason);
  }

  function getSerializableState() {
    return {
      phase: state.phase,
      updatedAt: state.updatedAt,
      lastReason: state.lastReason,
      camera: {
        enabled: state.camera.enabled,
        width: state.camera.width,
        height: state.camera.height,
        deviceId: state.camera.deviceId,
        label: state.camera.label,
        error: state.camera.error,
      },
      selection: state.selection
        ? {
            id: state.selection.id,
            source: state.selection.source,
            url: state.selection.url,
            objectUrl: state.selection.objectUrl || null,
            alt: state.selection.alt || "",
            width: state.selection.width || null,
            height: state.selection.height || null,
            mimeType: state.selection.mimeType || null,
            filename: state.selection.filename || null,
            hasBlob: Boolean(state.selection.blob),
            blobSize: state.selection.blobSize || null,
            blobError: state.selection.blobError || null,
            selectedAt: state.selection.selectedAt,
          }
        : null,
      latestFrame: state.latestFrame
        ? {
            capturedAt: state.latestFrame.capturedAt,
            width: state.latestFrame.width,
            height: state.latestFrame.height,
            mimeType: state.latestFrame.mimeType,
            blobSize: state.latestFrame.blobSize,
            hasBlob: Boolean(state.latestFrame.blob),
          }
        : null,
      result: {
        status: state.result.status,
        message: state.result.message,
        startedAt: state.result.startedAt,
        completedAt: state.result.completedAt,
        mock: state.result.mock,
      },
    };
  }

  function syncToBackground(reason, snapshot) {
    if (!window.HairSwapBridge?.isValid()) {
      return;
    }

    window.HairSwapBridge.sendMessage({
      type: "runtime-state",
      payload: {
        reason,
        state: snapshot,
      },
    }).catch((error) => {
      console.debug("[HairSwap] Unable to sync state to background", error);
    });
  }

  function sendSelectionToBackground(selection) {
    if (!selection || !window.HairSwapBridge?.isValid()) {
      return;
    }

    window.HairSwapBridge.sendMessage({
      type: "hairstyle-selected",
      payload: {
        id: selection.id,
        source: selection.source,
        url: selection.url || selection.objectUrl || null,
        alt: selection.alt || "",
        width: selection.width || null,
        height: selection.height || null,
        mimeType: selection.mimeType || null,
        blobSize: selection.blobSize || null,
        blobError: selection.blobError || null,
        selectedAt: selection.selectedAt,
      },
    }).catch((error) => {
      console.debug("[HairSwap] Unable to send selection to background", error);
    });
  }

  function attachVideoElement(element) {
    videoElement = element || null;
    emitState("video-element-attached");
  }

  function setCameraError(error) {
    state.camera.enabled = false;
    state.camera.stream = null;
    state.camera.error = error ? String(error) : "Unknown camera error";
    refreshPhase("camera-error");
  }

  function setCameraStream(stream) {
    const track = stream && stream.getVideoTracks ? stream.getVideoTracks()[0] : null;
    const settings = track && track.getSettings ? track.getSettings() : {};

    state.camera.enabled = Boolean(stream);
    state.camera.stream = stream || null;
    state.camera.width = settings.width || null;
    state.camera.height = settings.height || null;
    state.camera.deviceId = settings.deviceId || null;
    state.camera.label = track ? track.label || null : null;
    state.camera.error = null;

    refreshPhase("camera-stream-set");
  }

  function resetSession() {
    state.selection = null;
    state.latestFrame = null;
    state.result = getDefaultResultState();
    state.camera.error = null;
    refreshPhase("session-reset");
  }

  function buildSelectionId() {
    return `style_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  async function fetchImageBlob(url) {
    try {
      const response = await fetch(url, { mode: "cors" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return await response.blob();
    } catch (error) {
      return { error: String(error) };
    }
  }

  async function normalizeSelection(rawSelection) {
    const normalized = {
      id: buildSelectionId(),
      source: rawSelection.source || "unknown",
      url: rawSelection.url || null,
      objectUrl: rawSelection.objectUrl || null,
      alt: rawSelection.alt || "",
      width: rawSelection.width || null,
      height: rawSelection.height || null,
      filename: rawSelection.name || rawSelection.filename || null,
      selectedAt: nowIso(),
      blob: rawSelection.blob || null,
      blobSize: null,
      mimeType: null,
      blobError: null,
    };

    if (normalized.blob instanceof Blob) {
      normalized.blobSize = normalized.blob.size;
      normalized.mimeType = normalized.blob.type || null;
      return normalized;
    }

    if (normalized.url) {
      const blobResult = await fetchImageBlob(normalized.url);
      if (blobResult instanceof Blob) {
        normalized.blob = blobResult;
        normalized.blobSize = blobResult.size;
        normalized.mimeType = blobResult.type || null;
      } else if (blobResult && blobResult.error) {
        normalized.blobError = blobResult.error;
      }
    }

    return normalized;
  }

  function canvasToBlob(canvas, mimeType, quality) {
    return new Promise((resolve) => {
      canvas.toBlob(resolve, mimeType, quality);
    });
  }

  function loadImageElement(blob) {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(blob);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Unable to decode the hairstyle reference image."));
      };
      image.src = objectUrl;
    });
  }

  // Lucy's reference guidance asks for head-and-shoulders framing at 512px+. Padding the image
  // onto a landscape canvas shrank the hairstyle below that, so keep the original aspect ratio
  // and only downscale when the image is larger than the model resolution.
  async function prepareReferenceImage(blob) {
    if (!(blob instanceof Blob)) {
      return blob;
    }

    try {
      const source = await loadImageElement(blob);
      const sourceWidth = source.naturalWidth || source.width;
      const sourceHeight = source.naturalHeight || source.height;
      if (!sourceWidth || !sourceHeight) {
        return blob;
      }

      const maxSide = Math.max(REFERENCE_WIDTH, REFERENCE_HEIGHT);
      const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));

      const context = canvas.getContext("2d");
      if (!context) {
        return blob;
      }

      context.drawImage(source, 0, 0, canvas.width, canvas.height);

      const prepared = await canvasToBlob(canvas, "image/jpeg", 0.92);
      return prepared || blob;
    } catch (error) {
      console.debug("[HairSwap] Reference image preparation failed, using original", error);
      return blob;
    }
  }

  async function captureCurrentFrame() {
    if (!videoElement || !state.camera.enabled) {
      return null;
    }

    if (!videoElement.videoWidth || !videoElement.videoHeight) {
      return null;
    }

    const canvas = document.createElement("canvas");
    canvas.width = videoElement.videoWidth;
    canvas.height = videoElement.videoHeight;

    const context = canvas.getContext("2d");
    if (!context) {
      return null;
    }

    context.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
    const blob = await canvasToBlob(canvas, "image/jpeg", 0.9);
    if (!blob) {
      return null;
    }

    state.latestFrame = {
      capturedAt: nowIso(),
      width: canvas.width,
      height: canvas.height,
      mimeType: blob.type || "image/jpeg",
      blobSize: blob.size,
      blob,
    };

    emitState("frame-captured");
    return state.latestFrame;
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Unable to read the reference image."));
      reader.readAsDataURL(blob);
    });
  }

  function requestHairExtraction(payload) {
    if (!window.HairSwapBridge) {
      return Promise.reject(new Error("HairSwap extension bridge is not loaded."));
    }

    return window.HairSwapBridge.sendMessage({
      type: "extract-hair-reference",
      payload,
    }).then((response) => {
      if (!response?.ok || !response.dataUrl) {
        throw new Error(response?.error || "Hair extraction failed.");
      }
      return response.dataUrl;
    });
  }

  async function getSelectionBlob(selection) {
    if (selection.blob instanceof Blob) {
      return selection.blob;
    }
    if (selection.objectUrl) {
      const response = await fetch(selection.objectUrl);
      return response.blob();
    }
    if (selection.url) {
      const blobResult = await fetchImageBlob(selection.url);
      if (blobResult instanceof Blob) {
        return blobResult;
      }
    }
    return null;
  }

  // Strip identity from the reference before analysis. A real face in the photo makes Lucy
  // treat the edit as a character swap even when we only send text to realtime.
  async function resolveHairstyleDescription(selection) {
    console.log("[HairSwap] Resolving hairstyle description", {
      source: selection.source,
      hasBlob: Boolean(selection.blob),
      alt: selection.alt || "",
    });

    const originalBlob = await getSelectionBlob(selection);
    if (!originalBlob) {
      throw new Error("No usable hairstyle reference image was available.");
    }

    try {
      const payload = { dataUrl: await blobToDataUrl(originalBlob) };
      console.log("[HairSwap] Requesting hair extraction for analysis...");
      const extractedDataUrl = await requestHairExtraction(payload);
      const extractedBlob = await (await fetch(extractedDataUrl)).blob();

      const analyzed = await analyzeExtractedHair(extractedBlob);
      const altHint = sanitizeAltText(selection.alt);
      const description = mergeHairDescription(analyzed, altHint);

      console.log("[HairSwap] Hairstyle description ready", {
        analyzed,
        altHint,
        description,
      });

      if (!description) {
        throw new Error("Could not describe the selected hairstyle.");
      }

      return description;
    } catch (error) {
      console.warn("[HairSwap] Hairstyle description failed", error);
      throw new Error(
        "Could not analyze the hairstyle from this image. Try another photo with a clearer view of the hair."
      );
    }
  }

  function sanitizeAltText(alt) {
    const cleaned = String(alt || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned || /logo|icon|button|pinterest|save|share/i.test(cleaned)) {
      return "";
    }
    return cleaned.slice(0, 180);
  }

  function mergeHairDescription(analyzed, altHint) {
    if (analyzed && altHint) {
      return `${analyzed}, matching ${altHint.toLowerCase()}`;
    }
    return analyzed || altHint || "";
  }

  function classifyHairColor(r, g, b) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lightness = (max + min) / 2;
    const saturation = max === 0 ? 0 : (max - min) / max;

    if (lightness < 45) {
      return "black";
    }
    if (lightness > 190 && saturation < 0.12) {
      return "light blonde";
    }
    if (lightness > 165 && saturation < 0.2) {
      return "blonde";
    }
    if (r > g + 18 && r > b + 10) {
      return saturation > 0.25 ? "auburn" : "warm brown";
    }
    if (g > r + 8 && g > b + 8) {
      return "ash brown";
    }
    if (lightness > 120) {
      return "medium brown";
    }
    return "dark brown";
  }

  function classifyHairLength(topY, bottomY, imageHeight) {
    const span = Math.max(0, bottomY - topY);
    const ratio = span / Math.max(1, imageHeight);
    if (ratio > 0.72) {
      return "long";
    }
    if (ratio > 0.48) {
      return "medium-length";
    }
    return "short";
  }

  function estimateHairTexture(samples) {
    if (samples.length < 40) {
      return "natural";
    }

    let variance = 0;
    for (const sample of samples) {
      const luma = (sample.r + sample.g + sample.b) / 3;
      variance += Math.abs(luma - sample.luma);
    }
    variance /= samples.length;

    if (variance > 28) {
      return "wavy";
    }
    if (variance > 18) {
      return "slightly wavy";
    }
    return "straight";
  }

  async function analyzeExtractedHair(blob) {
    const source = await loadImageElement(blob);
    const width = source.naturalWidth || source.width;
    const height = source.naturalHeight || source.height;
    if (!width || !height) {
      return "";
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      return "";
    }

    context.drawImage(source, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;

    let colorTotals = { r: 0, g: 0, b: 0, count: 0 };
    let textureSamples = [];
    let topY = height;
    let bottomY = 0;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        const r = pixels[index];
        const g = pixels[index + 1];
        const b = pixels[index + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const saturation = max === 0 ? 0 : (max - min) / max;

        // Ignore white background and the featureless gray mannequin head.
        if (r > 245 && g > 245 && b > 245) {
          continue;
        }
        if (Math.abs(r - g) < 12 && Math.abs(g - b) < 12 && r > 150 && r < 235) {
          continue;
        }
        if (saturation < 0.08 && r > 120) {
          continue;
        }

        colorTotals.r += r;
        colorTotals.g += g;
        colorTotals.b += b;
        colorTotals.count += 1;
        topY = Math.min(topY, y);
        bottomY = Math.max(bottomY, y);
        if (colorTotals.count % 4 === 0) {
          textureSamples.push({ r, g, b, luma: (r + g + b) / 3 });
        }
      }
    }

    if (colorTotals.count < 120) {
      return "";
    }

    const avgR = Math.round(colorTotals.r / colorTotals.count);
    const avgG = Math.round(colorTotals.g / colorTotals.count);
    const avgB = Math.round(colorTotals.b / colorTotals.count);
    const color = classifyHairColor(avgR, avgG, avgB);
    const length = classifyHairLength(topY, bottomY, height);
    const texture = estimateHairTexture(textureSamples);

    return `${length} ${texture} ${color} hair with natural volume and a realistic scalp attachment`;
  }

  async function applyWithLucy(selection, onReferenceReady) {
    if (!window.HairSwapLucy) {
      throw new Error("Lucy client is not loaded.");
    }

    if (!state.camera.enabled) {
      throw new Error("Camera must be active before applying a hairstyle.");
    }

    // Analyze the selected hairstyle into text, then apply with a text-only Lucy session.
    // Sending any reference image to Lucy triggers character identity swap.
    const description = await resolveHairstyleDescription(selection);
    if (typeof onReferenceReady === "function") {
      onReferenceReady();
    }
    await window.HairSwapLucy.applyHairstyle(state.camera.stream, description);
  }

  async function registerSelection(rawSelection) {
    if (!window.HairSwapBridge?.isValid()) {
      const refreshMessage = window.HairSwapBridge?.REFRESH_MESSAGE ||
        "HairSwap was updated. Refresh this page (⌘R / Ctrl+R) to continue.";
      state.result = {
        status: "error",
        message: refreshMessage,
        startedAt: nowIso(),
        completedAt: nowIso(),
        mock: false,
      };
      state.phase = PHASES.ERROR;
      emitState("extension-context-invalid");
      throw new Error(refreshMessage);
    }

    try {
      const verify = await window.HairSwapBridge.sendMessage({ type: "verify-decart-api" });
      if (!verify?.ok) {
        throw new Error(
          verify?.error ||
            "Decart API key is missing. Open HairSwap Settings and paste your dct_ key."
        );
      }
    } catch (error) {
      throw window.HairSwapBridge.normalizeError(error);
    }

    console.log("[HairSwap] registerSelection called", {
      source: rawSelection?.source,
      hasUrl: Boolean(rawSelection?.url),
      hasBlob: Boolean(rawSelection?.blob),
      cameraEnabled: state.camera.enabled,
    });

    state.result = {
      status: "loading",
      message: "Preparing your selected hairstyle...",
      startedAt: nowIso(),
      completedAt: null,
      mock: false,
    };
    emitState("selection-loading");
    console.log("[HairSwap] Set status to loading, emitted state");

    try {
      const normalized = await normalizeSelection(rawSelection);
      state.selection = normalized;
      refreshPhase("selection-registered");
      sendSelectionToBackground(normalized);

      if (state.camera.enabled) {
        await captureCurrentFrame();
      }

      state.result = {
        status: "applying",
        message: "Analyzing the hairstyle from the image... (about 30 seconds)",
        startedAt: state.result.startedAt,
        completedAt: null,
        mock: false,
      };
      refreshPhase("selection-applying");

      await applyWithLucy(normalized, () => {
        state.result = {
          status: "applying",
          message: "Applying the hairstyle to your live video...",
          startedAt: state.result.startedAt,
          completedAt: null,
          mock: false,
        };
        refreshPhase("selection-applying-live");
      });

      state.phase = PHASES.LIVE;
      state.result = {
        status: "live",
        message: "Live hairstyle try-on is running.",
        startedAt: state.result.startedAt,
        completedAt: nowIso(),
        mock: false,
      };
      emitState("selection-live");

      return {
        selection: state.selection,
        frame: state.latestFrame,
        state: getSerializableState(),
      };
    } catch (error) {
      console.error("[HairSwap] Failed to apply hairstyle", error);
      state.result = {
        status: "error",
        message: error?.message || "Failed to apply hairstyle with Lucy.",
        startedAt: state.result.startedAt,
        completedAt: nowIso(),
        mock: false,
      };
      state.phase = PHASES.ERROR;
      emitState("selection-error");
      throw error;
    }
  }

  window.HairSwapRuntime = {
    PHASES,
    attachVideoElement,
    captureCurrentFrame,
    getState: getSerializableState,
    registerSelection,
    resetSession,
    setCameraError,
    setCameraStream,
  };

  emitState("runtime-ready");
})();
