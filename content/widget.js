(function initHairSwapWidget() {
  if (window.__hairswapWidgetLoaded) {
    return;
  }
  window.__hairswapWidgetLoaded = true;

  const state = {
    expanded: false,
    enlarged: false,
    cameraEnabled: false,
    cameraRequestId: 0,
    stream: null,
    draggingWidget: false,
    position: null,
  };

  const EDGE_MARGIN = 20;
  const COLLAPSED_SIZE = 60;
  const EXPANDED_WIDTH = 415;
  const EXPANDED_HEIGHT = 352;
  const ENLARGED_WIDTH = 520;
  const ENLARGED_HEIGHT = 440;

  const ids = {
    root: "hairswap-root",
    widget: "hairswap-widget",
    preview: "hairswap-preview",
    video: "hairswap-video",
    placeholder: "hairswap-placeholder",
    toggle: "hairswap-toggle",
    enlarge: "hairswap-enlarge",
    header: "hairswap-header",
    previewOverlay: "hairswap-preview-overlay",
    overlayText: "hairswap-overlay-text",
    browse: "hairswap-browse",
    fileInput: "hairswap-file-input",
    dropbar: "hairswap-dropbar",
  };

  function assetUrl(filename) {
    const url = window.HairSwapBridge?.getAssetUrl(`content/assets/${filename}`);
    return url || `content/assets/${filename}`;
  }

  function showExtensionRefreshMessage(message) {
    const { placeholder, previewOverlay } = getEls();
    if (previewOverlay) {
      previewOverlay.classList.remove("visible");
    }
    if (placeholder) {
      placeholder.textContent = message;
      placeholder.classList.add("visible");
    }
  }

  function ensureExtensionContext() {
    if (window.HairSwapBridge?.isValid()) {
      return true;
    }

    showExtensionRefreshMessage(
      window.HairSwapBridge?.REFRESH_MESSAGE ||
        "HairSwap was updated. Refresh this page (⌘R / Ctrl+R) to continue."
    );
    return false;
  }

  function createRoot() {
    const root = document.createElement("div");
    root.id = ids.root;
    root.innerHTML = `
      <div id="hairswap-widget" role="dialog" aria-label="HairSwap widget">
        <div id="hairswap-header">
          <button id="hairswap-enlarge" type="button" aria-label="Enlarge widget">
            <img src="${assetUrl("fullscreen.svg")}" alt="" width="20" height="20" />
          </button>
          <div id="hairswap-badge" aria-hidden="true">HS</div>
          <div id="hairswap-title">HairSwap</div>
          <button id="hairswap-toggle" type="button" aria-label="Close widget">
            <img src="${assetUrl("cancel.svg")}" alt="" width="20" height="20" />
          </button>
        </div>
        <div id="hairswap-body">
          <div id="hairswap-preview" aria-label="Camera preview and image drop zone">
            <video id="hairswap-video" autoplay playsinline muted></video>
            <div id="hairswap-placeholder">Camera access was blocked. Allow camera permissions to continue.</div>
            <div id="hairswap-preview-overlay">
              <div id="hairswap-shimmer-card" aria-hidden="true">
                <div class="hairswap-shimmer-line hairswap-shimmer-line-wide"></div>
                <div class="hairswap-shimmer-line"></div>
                <div class="hairswap-shimmer-line hairswap-shimmer-line-short"></div>
              </div>
              <div id="hairswap-overlay-text">Preparing hairstyle...</div>
            </div>
            <div id="hairswap-dropbar">
              <div id="hairswap-drop-hint">
                <img src="${assetUrl("gallery.svg")}" alt="" width="20" height="20" />
                <span>Drag a product image here.</span>
              </div>
              <button id="hairswap-browse" type="button">Browse files</button>
            </div>
            <input id="hairswap-file-input" type="file" accept="image/*" />
          </div>
        </div>
      </div>
    `;
    return root;
  }

  function getEls() {
    return {
      root: document.getElementById(ids.root),
      widget: document.getElementById(ids.widget),
      preview: document.getElementById(ids.preview),
      video: document.getElementById(ids.video),
      placeholder: document.getElementById(ids.placeholder),
      toggle: document.getElementById(ids.toggle),
      enlarge: document.getElementById(ids.enlarge),
      header: document.getElementById(ids.header),
      previewOverlay: document.getElementById(ids.previewOverlay),
      overlayText: document.getElementById(ids.overlayText),
      browse: document.getElementById(ids.browse),
      fileInput: document.getElementById(ids.fileInput),
      dropbar: document.getElementById(ids.dropbar),
    };
  }

  function setStatus() {
    // Status copy is no longer shown in the redesigned UI.
  }

  function getExpandedSize() {
    const width = state.enlarged ? ENLARGED_WIDTH : EXPANDED_WIDTH;
    const height = state.enlarged ? ENLARGED_HEIGHT : EXPANDED_HEIGHT;
    return {
      width: Math.min(width, Math.max(COLLAPSED_SIZE, window.innerWidth - EDGE_MARGIN * 2)),
      height: Math.min(height, Math.max(COLLAPSED_SIZE, window.innerHeight - EDGE_MARGIN * 2)),
    };
  }

  function getTargetSize(expanded) {
    if (!expanded) {
      return { width: COLLAPSED_SIZE, height: COLLAPSED_SIZE };
    }
    return getExpandedSize();
  }

  function clampPosition(left, top, width, height) {
    return {
      left: Math.min(window.innerWidth - width - EDGE_MARGIN, Math.max(EDGE_MARGIN, left)),
      top: Math.min(window.innerHeight - height - EDGE_MARGIN, Math.max(EDGE_MARGIN, top)),
    };
  }

  function setWidgetPosition(left, top, options = {}) {
    const { widget } = getEls();
    if (!widget) {
      return;
    }

    const { animate = true } = options;
    if (!animate) {
      widget.classList.add("hairswap-no-motion");
    }

    widget.style.right = "auto";
    widget.style.bottom = "auto";
    widget.style.left = `${left}px`;
    widget.style.top = `${top}px`;
    state.position = { left, top };

    if (!animate) {
      void widget.offsetWidth;
      widget.classList.remove("hairswap-no-motion");
    }
  }

  function applyDockedPosition(options = {}) {
    const size = getTargetSize(state.expanded);
    const next = clampPosition(
      window.innerWidth - size.width - EDGE_MARGIN,
      window.innerHeight - size.height - EDGE_MARGIN,
      size.width,
      size.height
    );
    setWidgetPosition(next.left, next.top, options);
  }

  function positionFromBottomRightAnchor(expanded) {
    const { widget } = getEls();
    if (!widget) {
      return null;
    }

    const rect = widget.getBoundingClientRect();
    const size = getTargetSize(expanded);
    return clampPosition(rect.right - size.width, rect.bottom - size.height, size.width, size.height);
  }

  function applyWidgetMetrics(options = {}) {
    const { widget } = getEls();
    if (!widget) {
      return;
    }

    const { animate = true, anchorBottomRight = false } = options;
    const size = getTargetSize(state.expanded);
    const anchored = anchorBottomRight
      ? positionFromBottomRightAnchor(state.expanded)
      : state.position
        ? clampPosition(state.position.left, state.position.top, size.width, size.height)
        : null;

    if (!animate) {
      widget.classList.add("hairswap-no-motion");
    }

    widget.classList.toggle("expanded", state.expanded);
    widget.classList.toggle("enlarged", state.expanded && state.enlarged);
    widget.style.width = `${size.width}px`;
    widget.style.height = `${size.height}px`;

    if (anchored) {
      setWidgetPosition(anchored.left, anchored.top, { animate });
    } else {
      applyDockedPosition({ animate });
    }

    if (!animate) {
      void widget.offsetWidth;
      widget.classList.remove("hairswap-no-motion");
    }
  }

  function stopCamera(options = {}) {
    const { silent = false } = options;
    const { placeholder, video } = getEls();

    state.cameraRequestId += 1;

    if (window.HairSwapLucy) {
      window.HairSwapLucy.disconnect().catch((error) => {
        console.warn("[HairSwap] Lucy disconnect failed", error);
      });
    }

    if (state.stream) {
      for (const track of state.stream.getTracks()) {
        track.stop();
      }
    }

    state.stream = null;
    state.cameraEnabled = false;

    if (video) {
      video.srcObject = null;
      video.classList.remove("is-remote");
    }

    if (placeholder && !silent) {
      placeholder.classList.remove("visible");
    }

    if (window.HairSwapRuntime) {
      window.HairSwapRuntime.setCameraStream(null);
    }
  }

  async function verifyDecartApi() {
    if (!window.HairSwapBridge?.isValid()) {
      return {
        ok: false,
        error:
          window.HairSwapBridge?.REFRESH_MESSAGE ||
          "HairSwap was updated. Refresh this page (⌘R / Ctrl+R) to continue.",
      };
    }

    try {
      const response = await window.HairSwapBridge.sendMessage({ type: "verify-decart-api" });
      return response || { ok: false, error: "Unable to verify Decart API connection." };
    } catch (error) {
      return { ok: false, error: error?.message || String(error) };
    }
  }

  function showApiError(message) {
    const { placeholder, previewOverlay } = getEls();
    if (previewOverlay) {
      previewOverlay.classList.remove("visible");
    }
    if (placeholder) {
      placeholder.textContent = message;
      placeholder.classList.add("visible");
    }
  }

  async function enableCamera() {
    if (state.cameraEnabled || !state.expanded) {
      return;
    }

    const { video, placeholder } = getEls();
    if (!video) {
      return;
    }

    const requestId = ++state.cameraRequestId;

    if (placeholder) {
      placeholder.classList.remove("visible");
      placeholder.textContent = "Camera access was blocked. Allow camera permissions to continue.";
    }

    try {
      const constraints = window.HairSwapLucy?.getModelConstraints
        ? { audio: false, video: window.HairSwapLucy.getModelConstraints() }
        : {
            audio: false,
            video: {
              facingMode: "user",
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);

      if (requestId !== state.cameraRequestId || !state.expanded) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }

      state.stream = stream;
      state.cameraEnabled = true;
      video.classList.remove("is-remote");
      video.srcObject = stream;

      if (placeholder) {
        placeholder.classList.remove("visible");
      }

      if (window.HairSwapRuntime) {
        window.HairSwapRuntime.attachVideoElement(video);
        window.HairSwapRuntime.setCameraStream(stream);
      }

      const apiCheck = await verifyDecartApi();
      if (!apiCheck.ok) {
        showApiError(
          apiCheck.error ||
            "Decart API key is invalid. Open HairSwap Settings and paste a new dct_ key."
        );
      }

      if (window.HairSwapLucy?.connect) {
        window.HairSwapLucy.connect(stream).catch((error) => {
          console.warn("[HairSwap] Lucy setup failed", error);
        });
      }
    } catch (error) {
      console.error("[HairSwap] Camera request failed", error);
      if (requestId !== state.cameraRequestId) {
        return;
      }
      if (placeholder) {
        placeholder.textContent = error?.message || "Camera access was blocked.";
        placeholder.classList.add("visible");
      }
      if (window.HairSwapRuntime) {
        window.HairSwapRuntime.setCameraError(error);
      }
    }
  }

  function setExpanded(nextExpanded) {
    const wasExpanded = state.expanded;
    const next = Boolean(nextExpanded);
    if (wasExpanded === next) {
      return;
    }

    const { widget, enlarge } = getEls();
    if (!widget) {
      return;
    }

    const currentHeight = Math.round(widget.getBoundingClientRect().height) || COLLAPSED_SIZE;
    widget.style.height = `${currentHeight}px`;
    void widget.offsetWidth;

    state.expanded = next;
    if (!next) {
      state.enlarged = false;
    }

    const anchored = positionFromBottomRightAnchor(next);
    widget.classList.toggle("expanded", state.expanded);
    widget.classList.toggle("enlarged", state.expanded && state.enlarged);
    widget.style.height = `${getTargetSize(state.expanded).height}px`;
    widget.style.width = `${getTargetSize(state.expanded).width}px`;

    if (anchored) {
      setWidgetPosition(anchored.left, anchored.top, { animate: true });
    }

    if (enlarge) {
      enlarge.setAttribute("aria-label", state.enlarged ? "Shrink widget" : "Enlarge widget");
      enlarge.setAttribute("aria-pressed", state.enlarged ? "true" : "false");
    }

    window.dispatchEvent(
      new CustomEvent("hairswap:widget-state", {
        detail: {
          expanded: state.expanded,
          enlarged: state.enlarged,
          cameraEnabled: state.cameraEnabled,
        },
      })
    );

    if (state.expanded) {
      enableCamera();
    } else if (wasExpanded && state.cameraEnabled) {
      stopCamera({ silent: true });
    }
  }

  function setEnlarged(nextEnlarged) {
    if (!state.expanded) {
      return;
    }

    const next = Boolean(nextEnlarged);
    if (state.enlarged === next) {
      return;
    }

    const { widget, enlarge } = getEls();
    if (!widget) {
      return;
    }

    const currentRect = widget.getBoundingClientRect();
    widget.style.width = `${Math.round(currentRect.width)}px`;
    widget.style.height = `${Math.round(currentRect.height)}px`;
    void widget.offsetWidth;

    state.enlarged = next;
    const size = getExpandedSize();
    const anchored = clampPosition(
      currentRect.right - size.width,
      currentRect.bottom - size.height,
      size.width,
      size.height
    );

    widget.classList.toggle("enlarged", state.enlarged);
    widget.style.width = `${size.width}px`;
    widget.style.height = `${size.height}px`;
    setWidgetPosition(anchored.left, anchored.top, { animate: true });

    if (enlarge) {
      enlarge.setAttribute("aria-label", state.enlarged ? "Shrink widget" : "Enlarge widget");
      enlarge.setAttribute("aria-pressed", state.enlarged ? "true" : "false");
    }
  }

  function resetWidgetToDefault() {
    if (state.cameraEnabled) {
      stopCamera({ silent: true });
    }
    if (window.HairSwapRuntime) {
      window.HairSwapRuntime.resetSession();
    }
    state.enlarged = false;
    setExpanded(false);
  }

  function isInteractive() {
    return state.expanded;
  }

  function emitImageSelection(detail) {
    window.dispatchEvent(
      new CustomEvent("hairswap:image-selected", {
        detail,
      })
    );
  }

  function showLocalCamera() {
    const { video } = getEls();
    if (!video || !state.stream || !state.stream.active) {
      return;
    }
    video.srcObject = state.stream;
    video.classList.remove("is-remote");
  }

  function renderRuntimeState(runtimeState) {
    const { previewOverlay, overlayText, placeholder } = getEls();
    if (!runtimeState || !previewOverlay || !overlayText) {
      return;
    }

    const resultStatus = runtimeState.result?.status;

    if (resultStatus === "loading" || resultStatus === "applying") {
      if (placeholder) {
        placeholder.classList.remove("visible");
      }
      previewOverlay.classList.add("visible");
      overlayText.textContent =
        runtimeState.result.message ||
        (resultStatus === "applying" ? "Applying hairstyle..." : "Preparing hairstyle...");
    } else {
      previewOverlay.classList.remove("visible");
      overlayText.textContent = runtimeState.result?.message || "Preparing hairstyle...";
    }

    if (placeholder) {
      if (resultStatus === "error") {
        placeholder.textContent =
          runtimeState.result.message || "Unable to apply this hairstyle. Try another image.";
        placeholder.classList.add("visible");
      } else if (runtimeState.phase === "error" && runtimeState.camera?.error) {
        placeholder.textContent =
          runtimeState.camera.error ||
          "Camera access was blocked. Allow camera permissions to continue.";
        placeholder.classList.add("visible");
      } else if (resultStatus === "live" || resultStatus === "loading" || resultStatus === "applying") {
        placeholder.classList.remove("visible");
      }
    }
  }

  function attachBrowseHandlers() {
    const { browse, fileInput } = getEls();
    if (!browse || !fileInput) {
      return;
    }

    browse.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      fileInput.click();
    });

    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      
      console.log("[HairSwap] File input change", {
        hasFile: Boolean(file),
        fileType: file?.type,
        fileName: file?.name,
        fileSize: file?.size,
      });
      
      if (!file || !file.type.startsWith("image/")) {
        console.log("[HairSwap] Invalid file type, ignoring");
        return;
      }

      console.log("[HairSwap] Emitting browse-file selection");
      emitImageSelection({
        source: "browse-file",
        file,
        name: file.name,
        blob: file,
        objectUrl: URL.createObjectURL(file),
      });
    });
  }

  function attachDropHandlers() {
    const { preview, widget, dropbar } = getEls();
    if (!preview || !widget) {
      return;
    }

    const activateDropUi = (event) => {
      event.preventDefault();
      preview.classList.add("drag-over");
      widget.classList.add("drag-over");
    };

    const clearDropUi = (event) => {
      if (event) {
        event.preventDefault();
      }
      preview.classList.remove("drag-over");
      widget.classList.remove("drag-over");
    };

    ["dragenter", "dragover"].forEach((eventName) => {
      preview.addEventListener(eventName, activateDropUi);
      widget.addEventListener(eventName, activateDropUi);
      if (dropbar) {
        dropbar.addEventListener(eventName, activateDropUi);
      }
    });

    ["dragleave", "dragend"].forEach((eventName) => {
      preview.addEventListener(eventName, clearDropUi);
      widget.addEventListener(eventName, clearDropUi);
      if (dropbar) {
        dropbar.addEventListener(eventName, clearDropUi);
      }
    });

    const handleDrop = (event) => {
      clearDropUi(event);

      const dataTransfer = event.dataTransfer;
      if (!dataTransfer) {
        console.log("[HairSwap] Drop event but no dataTransfer");
        return;
      }

      const file = dataTransfer.files && dataTransfer.files[0];
      const droppedUrl =
        dataTransfer.getData("text/uri-list") || dataTransfer.getData("text/plain") || "";

      console.log("[HairSwap] Drop detected", {
        hasFile: Boolean(file),
        fileType: file?.type,
        fileName: file?.name,
        droppedUrl: droppedUrl?.slice(0, 100),
      });

      if (file && file.type.startsWith("image/")) {
        console.log("[HairSwap] Emitting drop-file selection");
        emitImageSelection({
          source: "drop-file",
          file,
          name: file.name,
          blob: file,
          objectUrl: URL.createObjectURL(file),
        });
        return;
      }

      if (droppedUrl) {
        console.log("[HairSwap] Emitting drop-url selection");
        emitImageSelection({
          source: "drop-url",
          url: droppedUrl.trim(),
        });
      }
    };

    preview.addEventListener("drop", handleDrop);
    widget.addEventListener("drop", handleDrop);
    if (dropbar) {
      dropbar.addEventListener("drop", handleDrop);
    }
  }

  function attachDragHandlers() {
    const { header, widget, toggle, enlarge } = getEls();
    if (!header || !widget || !toggle) {
      return;
    }

    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;

    header.addEventListener("pointerdown", (event) => {
      if (
        event.target === toggle ||
        event.target === enlarge ||
        event.target.closest("#hairswap-toggle") ||
        event.target.closest("#hairswap-enlarge")
      ) {
        return;
      }

      state.draggingWidget = true;
      widget.classList.add("is-dragging");
      pointerId = event.pointerId;
      const rect = widget.getBoundingClientRect();
      startX = event.clientX;
      startY = event.clientY;
      startLeft = rect.left;
      startTop = rect.top;
      state.position = { left: rect.left, top: rect.top };

      widget.style.right = "auto";
      widget.style.bottom = "auto";
      widget.style.left = `${rect.left}px`;
      widget.style.top = `${rect.top}px`;

      header.style.cursor = "grabbing";
      if (header.setPointerCapture) {
        header.setPointerCapture(pointerId);
      }
    });

    header.addEventListener("pointermove", (event) => {
      if (!state.draggingWidget) {
        return;
      }

      const size = getTargetSize(state.expanded);
      const next = clampPosition(
        startLeft + (event.clientX - startX),
        startTop + (event.clientY - startY),
        size.width,
        size.height
      );
      widget.style.left = `${next.left}px`;
      widget.style.top = `${next.top}px`;
      state.position = next;
    });

    const stopDragging = () => {
      if (!state.draggingWidget) {
        return;
      }
      state.draggingWidget = false;
      widget.classList.remove("is-dragging");
      header.style.cursor = "grab";
      if (pointerId !== null && header.releasePointerCapture) {
        try {
          header.releasePointerCapture(pointerId);
        } catch (error) {
          // Ignore release errors if capture was lost.
        }
      }
      pointerId = null;
    };

    header.addEventListener("pointerup", stopDragging);
    header.addEventListener("pointercancel", stopDragging);
  }

  function mountWidget() {
    if (document.getElementById(ids.root)) {
      return;
    }

    document.documentElement.appendChild(createRoot());

    const { widget, toggle, enlarge, video, browse, fileInput, placeholder } = getEls();
    if (!widget || !toggle || !enlarge || !video || !browse || !fileInput) {
      return;
    }

    if (!ensureExtensionContext()) {
      window.HairSwapWidget = {
        expand() {},
        collapse() {},
        isExpanded() {
          return false;
        },
        isActive() {
          return false;
        },
        isCameraEnabled() {
          return false;
        },
        setStatus,
      };
      return;
    }

    if (window.HairSwapRuntime) {
      window.HairSwapRuntime.attachVideoElement(video);
      renderRuntimeState(window.HairSwapRuntime.getState());
      window.addEventListener("hairswap:runtime-state", (event) => {
        renderRuntimeState(event.detail);
      });
    }

    if (window.HairSwapLucy?.setRemoteStreamHandler) {
      window.HairSwapLucy.setRemoteStreamHandler((remoteStream) => {
        if (!state.expanded || !video || !remoteStream) {
          return;
        }
        video.srcObject = remoteStream;
        video.classList.add("is-remote");
      });
    }

    window.addEventListener("hairswap:lucy-connection", (event) => {
      if (event.detail?.state !== "disconnected") {
        return;
      }
      showLocalCamera();
    });

    window.addEventListener("resize", () => {
      if (state.draggingWidget) {
        return;
      }
      applyWidgetMetrics({ animate: false });
    });

    widget.addEventListener("click", (event) => {
      if (state.expanded) {
        return;
      }
      if (event.target.closest("#hairswap-toggle") || event.target.closest("#hairswap-enlarge")) {
        return;
      }
      setExpanded(true);
    });

    toggle.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      resetWidgetToDefault();
    });

    enlarge.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      setEnlarged(!state.enlarged);
    });

    attachDragHandlers();
    attachDropHandlers();
    attachBrowseHandlers();

    widget.style.width = `${COLLAPSED_SIZE}px`;
    widget.style.height = `${COLLAPSED_SIZE}px`;
    applyDockedPosition({ animate: false });
    state.expanded = false;
    state.enlarged = false;
    widget.classList.remove("expanded", "enlarged");

    window.HairSwapWidget = {
      expand() {
        setExpanded(true);
      },
      collapse() {
        setExpanded(false);
      },
      isExpanded() {
        return state.expanded;
      },
      isActive() {
        return isInteractive();
      },
      isCameraEnabled() {
        return state.cameraEnabled;
      },
      setStatus,
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountWidget, { once: true });
  } else {
    mountWidget();
  }
})();
