(function initHairSwapContent() {
  if (window.__hairswapContentLoaded) {
    return;
  }
  window.__hairswapContentLoaded = true;

  let hoveredImage = null;
  let hoverOverlay = null;

  function ensureHoverOverlay() {
    if (hoverOverlay && document.body.contains(hoverOverlay)) {
      return hoverOverlay;
    }

    hoverOverlay = document.createElement("div");
    hoverOverlay.id = "hairswap-image-overlay";
    hoverOverlay.innerHTML = "<span>Click to try this style</span>";
    
    // Handle clicks directly on the overlay
    hoverOverlay.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      
      if (!hoveredImage || !canInteract()) {
        console.log("[HairSwap] Overlay clicked but no hoveredImage or can't interact");
        return;
      }
      
      const url = hoveredImage.currentSrc || hoveredImage.src || "";
      console.log("[HairSwap] Overlay clicked, selecting image:", url.slice(0, 100));
      
      void handleImageSelection({
        source: "overlay-click",
        url,
        alt: hoveredImage.alt || "",
        width: hoveredImage.naturalWidth || null,
        height: hoveredImage.naturalHeight || null,
      });
    });
    
    document.documentElement.appendChild(hoverOverlay);
    return hoverOverlay;
  }

  function canInteract() {
    return Boolean(window.HairSwapWidget && window.HairSwapWidget.isActive());
  }

  function isInsideWidget(node) {
    return node instanceof Element && Boolean(node.closest("#hairswap-root"));
  }

  function findImageTarget(node) {
    if (node instanceof HTMLImageElement) {
      return node;
    }

    if (node instanceof Element) {
      return node.closest("img");
    }

    return null;
  }

  function resolveImageFromEvent(event) {
    if (isInsideWidget(event.target)) {
      return null;
    }

    const directTarget = findImageTarget(event.target);
    if (isEligibleImage(directTarget)) {
      return directTarget;
    }

    if (hoveredImage && isEligibleImage(hoveredImage)) {
      const rect = hoveredImage.getBoundingClientRect();
      const withinHoveredImage =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;

      if (withinHoveredImage) {
        return hoveredImage;
      }
    }

    if (typeof document.elementsFromPoint === "function") {
      const elements = document.elementsFromPoint(event.clientX, event.clientY);
      for (const element of elements) {
        // The widget floats above the page, so anything it covers is not a click target.
        if (isInsideWidget(element)) {
          return null;
        }

        const fallbackTarget = findImageTarget(element);
        if (isEligibleImage(fallbackTarget)) {
          return fallbackTarget;
        }
      }
    }

    return null;
  }

  function isEligibleImage(node) {
    if (!(node instanceof HTMLImageElement)) {
      return false;
    }

    if (node.closest("#hairswap-root")) {
      return false;
    }

    const rect = node.getBoundingClientRect();
    return rect.width >= 48 && rect.height >= 48;
  }

  function hideHoverOverlay() {
    hoveredImage = null;
    if (hoverOverlay) {
      hoverOverlay.style.display = "none";
    }
  }

  function updateHoverOverlay() {
    if (!hoveredImage || !canInteract()) {
      hideHoverOverlay();
      return;
    }

    const rect = hoveredImage.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) {
      hideHoverOverlay();
      return;
    }

    const overlay = ensureHoverOverlay();
    overlay.style.display = "flex";
    overlay.style.left = `${Math.max(8, rect.left)}px`;
    overlay.style.top = `${Math.max(8, rect.top)}px`;
    overlay.style.width = `${Math.max(0, rect.width)}px`;
    overlay.style.height = `${Math.max(0, rect.height)}px`;
  }

  async function handleImageSelection(payload) {
    console.log("[HairSwap] handleImageSelection called with:", {
      source: payload?.source,
      url: payload?.url?.slice(0, 100),
      hasBlob: Boolean(payload?.blob),
      hasObjectUrl: Boolean(payload?.objectUrl),
    });

    if (!window.HairSwapRuntime) {
      console.error("[HairSwap] HairSwapRuntime not available!");
      return;
    }

    try {
      const runtimeResult = await window.HairSwapRuntime.registerSelection(payload);
      console.log("[HairSwap] registerSelection completed successfully");

        console.log("[HairSwap] Selected hairstyle image", {
        selection: runtimeResult.selection
          ? {
              id: runtimeResult.selection.id,
              source: runtimeResult.selection.source,
              url: runtimeResult.selection.url || runtimeResult.selection.objectUrl || null,
              mimeType: runtimeResult.selection.mimeType || null,
              blobSize: runtimeResult.selection.blobSize || null,
              blobError: runtimeResult.selection.blobError || null,
            }
          : payload,
        frame: runtimeResult.frame
          ? {
              capturedAt: runtimeResult.frame.capturedAt,
              width: runtimeResult.frame.width,
              height: runtimeResult.frame.height,
              mimeType: runtimeResult.frame.mimeType,
              blobSize: runtimeResult.frame.blobSize,
            }
          : null,
        state: runtimeResult.state,
      });
    } catch (error) {
      console.error("[HairSwap] handleImageSelection failed:", error);
      if (window.HairSwapRuntime?.getState) {
        const current = window.HairSwapRuntime.getState();
        if (current?.result?.status !== "error") {
          window.dispatchEvent(
            new CustomEvent("hairswap:runtime-state", {
              detail: {
                ...current,
                phase: "error",
                result: {
                  status: "error",
                  message:
                    error?.message ||
                    "Unable to apply this hairstyle. Check HairSwap Settings for a valid API key.",
                  startedAt: current.result?.startedAt || null,
                  completedAt: new Date().toISOString(),
                  mock: false,
                },
              },
            })
          );
        }
      }
    }
  }

  document.addEventListener(
    "mouseover",
    (event) => {
      const canAct = canInteract();
      const insideWidget = isInsideWidget(event.target);
      
      if (!canAct || insideWidget) {
        hideHoverOverlay();
        return;
      }

      const target = findImageTarget(event.target);
      const eligible = isEligibleImage(target);
      
      // Log every image hover attempt
      if (target) {
        console.log("[HairSwap] Mouseover image", {
          canInteract: canAct,
          insideWidget,
          hasTarget: Boolean(target),
          eligible,
          src: target.src?.slice(0, 60),
          width: target.getBoundingClientRect().width,
          height: target.getBoundingClientRect().height,
        });
      }
      
      if (!eligible) {
        return;
      }

      hoveredImage = target;
      updateHoverOverlay();
      console.log("[HairSwap] Overlay shown for image");
    },
    true
  );

  document.addEventListener(
    "mouseout",
    (event) => {
      if (!hoveredImage) {
        return;
      }

      // Don't clear if moving to the overlay itself
      if (event.relatedTarget && event.relatedTarget.closest("#hairswap-image-overlay")) {
        return;
      }

      const target = findImageTarget(event.target);
      if (target === hoveredImage) {
        hideHoverOverlay();
      }
    },
    true
  );

  document.addEventListener(
    "scroll",
    () => {
      if (hoveredImage) {
        updateHoverOverlay();
      }
    },
    true
  );

  window.addEventListener("resize", updateHoverOverlay);
  window.addEventListener("hairswap:widget-state", updateHoverOverlay);

  document.addEventListener(
    "click",
    (event) => {
      const canAct = canInteract();
      const insideWidget = isInsideWidget(event.target);
      
      if (!canAct || insideWidget) {
        return;
      }

      const target = resolveImageFromEvent(event);
      const eligible = isEligibleImage(target);
      
      console.log("[HairSwap] Click detected", {
        canInteract: canAct,
        insideWidget,
        hasTarget: Boolean(target),
        eligible,
        targetSrc: target?.src?.slice(0, 80),
      });

      if (!eligible) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      const url = target.currentSrc || target.src || "";
      console.log("[HairSwap] Processing image click, URL:", url.slice(0, 100));
      
      void handleImageSelection({
        source: "click",
        url,
        alt: target.alt || "",
        width: target.naturalWidth || null,
        height: target.naturalHeight || null,
      });
    },
    true
  );

  document.addEventListener(
    "dragstart",
    (event) => {
      if (isInsideWidget(event.target)) {
        return;
      }

      const target = findImageTarget(event.target);
      if (!isEligibleImage(target)) {
        return;
      }

      const url = target.currentSrc || target.src || "";
      if (!url || !event.dataTransfer) {
        return;
      }

      try {
        event.dataTransfer.setData("text/uri-list", url);
        event.dataTransfer.setData("text/plain", url);
        event.dataTransfer.effectAllowed = "copy";
      } catch (error) {
        console.debug("[HairSwap] Unable to attach drag payload", error);
      }
    },
    true
  );

  window.addEventListener("hairswap:image-selected", (event) => {
    console.log("[HairSwap] hairswap:image-selected event received", {
      hasDetail: Boolean(event.detail),
      source: event.detail?.source,
    });
    
    if (!event.detail) {
      return;
    }

    void handleImageSelection(event.detail);
  });

  if (window.HairSwapBridge?.isValid()) {
    window.HairSwapBridge.sendMessage({ type: "ping" }).catch(() => {});
  }
})();
