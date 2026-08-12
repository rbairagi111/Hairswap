(function initHairSwapLucy() {
  if (window.__hairswapLucyLoaded) {
    return;
  }
  window.__hairswapLucyLoaded = true;

  // Lucy treats reference images as character identity targets — sending one swaps the
  // whole face. Hair edits must be text-only; never pass a reference image to realtime.
  const ENHANCE_PROMPT = true;
  const MODEL_NAME = "lucy-2.5";

  function buildHairstylePrompt(description) {
    const details = String(description || "").trim() || "the selected hairstyle";
    return (
      `Replace the person's hair with ${details}. ` +
      "Include the exact length, cut, layers, curl pattern, texture, parting, volume, and color. " +
      "The hair attaches naturally to the scalp and moves with head motion. " +
      "Keep the person's face, facial features, skin tone, glasses, and background unchanged."
    );
  }

  let realtimeClient = null;
  let localStream = null;
  let remoteStream = null;
  let connectPromise = null;
  let status = "idle";
  let lastError = null;
  let remoteStreamHandler = null;
  let sessionNonce = 0;

  function emit(type, detail) {
    window.dispatchEvent(
      new CustomEvent(type, {
        detail: detail || {},
      })
    );
  }

  function setStatus(nextStatus, extra) {
    status = nextStatus;
    emit("hairswap:lucy-status", {
      status,
      error: lastError,
      ...(extra || {}),
    });
  }

  function getSdk() {
    const sdk = typeof DecartSDK !== "undefined" ? DecartSDK : null;
    if (!sdk || typeof sdk.createDecartClient !== "function" || !sdk.models) {
      throw new Error("Decart SDK failed to load.");
    }
    return sdk;
  }

  function requestClientToken() {
    if (!window.HairSwapBridge) {
      return Promise.reject(new Error("HairSwap extension bridge is not loaded."));
    }

    return window.HairSwapBridge.sendMessage({ type: "create-decart-token" }).then((response) => {
      if (!response?.ok || !response.apiKey) {
        throw new Error(response?.error || "Failed to create Decart client token.");
      }
      return response;
    });
  }

  function setRemoteStreamHandler(handler) {
    remoteStreamHandler = typeof handler === "function" ? handler : null;
  }

  function deliverRemoteStream(stream) {
    remoteStream = stream || null;
    if (typeof remoteStreamHandler === "function") {
      remoteStreamHandler(stream || null);
    }
    emit("hairswap:lucy-remote-stream", { stream: stream || null });
  }

  function isConnectionError(error) {
    return /websocket|not open|closed|disconnect|timeout|network|failed|socket/i.test(
      error?.message || String(error)
    );
  }

  function getModelConstraints() {
    try {
      const sdk = getSdk();
      const model = sdk.models.realtime(MODEL_NAME);
      return {
        facingMode: "user",
        frameRate: model.fps,
        width: { ideal: model.width },
        height: { ideal: model.height },
      };
    } catch (error) {
      return {
        facingMode: "user",
        width: { ideal: 1280 },
        height: { ideal: 720 },
      };
    }
  }

  function readPromptConfig() {
    if (!window.HairSwapBridge) {
      return Promise.resolve({ useCustomPrompt: false, customPrompt: "" });
    }

    return window.HairSwapBridge.readLocalStorage(["hairPrompt", "useCustomHairPrompt"])
      .then((result) => {
        const customPrompt = String(result?.hairPrompt || "").trim();
        return {
          useCustomPrompt: Boolean(result?.useCustomHairPrompt && customPrompt),
          customPrompt,
        };
      })
      .catch(() => ({ useCustomPrompt: false, customPrompt: "" }));
  }

  async function disconnectSession() {
    const client = realtimeClient;
    realtimeClient = null;
    remoteStream = null;
    connectPromise = null;
    deliverRemoteStream(null);

    if (client && typeof client.disconnect === "function") {
      try {
        await client.disconnect();
      } catch (error) {
        console.warn("[HairSwap] Lucy disconnect failed", error);
      }
    }
  }

  async function connect(stream, options = {}) {
    if (stream && stream.active) {
      localStream = stream;
    }

    if (!localStream || !localStream.active) {
      throw new Error("Camera must be active before applying a hairstyle.");
    }

    if (typeof options.onRemoteStream === "function") {
      setRemoteStreamHandler(options.onRemoteStream);
    }

    return null;
  }

  async function disconnect() {
    await disconnectSession();
    localStream = null;
    lastError = null;
    setStatus("idle");
  }

  async function createFreshSession(stream, initialState) {
    console.log("[HairSwap] Creating fresh Lucy session", {
      hasStream: Boolean(stream),
      streamActive: stream?.active,
      hasPrompt: Boolean(initialState?.prompt),
      promptText: initialState?.prompt?.text?.slice(0, 80) + "...",
      textOnly: !initialState?.image,
    });

    const sdk = getSdk();
    const model = sdk.models.realtime(MODEL_NAME);
    console.log("[HairSwap] Using model:", MODEL_NAME, model);

    const token = await requestClientToken();
    console.log("[HairSwap] Got client token, expires:", token.expiresAt);

    const client = sdk.createDecartClient({ apiKey: token.apiKey });
    const nonce = ++sessionNonce;

    setStatus("connecting");

    console.log("[HairSwap] Connecting to Lucy realtime...");
    const session = await client.realtime.connect(stream, {
      model,
      mirror: "auto",
      initialState,
      onRemoteStream: (editedStream) => {
        console.log("[HairSwap] onRemoteStream received", {
          nonce,
          sessionNonce,
          hasStream: Boolean(editedStream),
          streamActive: editedStream?.active,
          tracks: editedStream?.getTracks?.()?.length,
        });
        if (nonce !== sessionNonce) {
          console.warn("[HairSwap] Ignoring stale remote stream (nonce mismatch)");
          return;
        }
        deliverRemoteStream(editedStream);
        setStatus("streaming");
      },
    });
    console.log("[HairSwap] Lucy session connected", session);

    if (typeof session.on === "function") {
      session.on("connectionChange", (connectionState) => {
        if (nonce !== sessionNonce) {
          return;
        }
        emit("hairswap:lucy-connection", { state: connectionState });
        if (connectionState === "disconnected") {
          realtimeClient = null;
          remoteStream = null;
          deliverRemoteStream(null);
          setStatus("disconnected");
        }
      });
      session.on("error", (error) => {
        if (nonce !== sessionNonce) {
          return;
        }
        lastError = error?.message || String(error);
      });
    }

    realtimeClient = session;
    setStatus("connected");
    return session;
  }

  async function applyHairstyle(streamOrPrompt, maybePrompt, maybeOptions) {
    let sourceStream = streamOrPrompt;
    let promptInput = maybePrompt;
    let options = maybeOptions || {};

    if (maybePrompt === undefined) {
      sourceStream = localStream;
      promptInput = streamOrPrompt;
      options = {};
    }

    if (sourceStream && sourceStream.active) {
      localStream = sourceStream;
    }

    if (!localStream || !localStream.active) {
      throw new Error("Camera must be active before applying a hairstyle.");
    }

    const description = String(promptInput || "").trim();
    if (!description) {
      throw new Error("A hairstyle description is required.");
    }

    const promptConfig = await readPromptConfig();
    const resolvedPrompt = promptConfig.useCustomPrompt
      ? promptConfig.customPrompt
      : buildHairstylePrompt(description);
    const enhance = options.enhance === undefined ? ENHANCE_PROMPT : Boolean(options.enhance);

    const attempt = async () => {
      await disconnectSession();
      const lucyStream = new MediaStream(localStream.getVideoTracks().map((track) => track.clone()));
      return createFreshSession(lucyStream, {
        prompt: {
          text: resolvedPrompt,
          enhance,
        },
      });
    };

    lastError = null;
    setStatus("applying", {
      promptSource: promptConfig.useCustomPrompt ? "custom" : "runtime",
      textOnly: true,
    });

    try {
      await attempt();
      setStatus("applied");
    } catch (error) {
      if (!isConnectionError(error)) {
        lastError = error?.message || String(error);
        setStatus("error");
        throw error;
      }

      console.warn("[HairSwap] Lucy apply failed, retrying once", error);
      try {
        await attempt();
        setStatus("applied");
      } catch (retryError) {
        lastError = retryError?.message || String(retryError);
        setStatus("error");
        throw new Error(
          `Lost the connection to Lucy while applying the hairstyle. ${lastError || ""}`.trim()
        );
      }
    }
  }

  window.HairSwapLucy = {
    MODEL_NAME,
    buildHairstylePrompt,
    applyHairstyle,
    connect,
    disconnect,
    setRemoteStreamHandler,
    getModelConstraints,
    getRemoteStream() {
      return remoteStream;
    },
    getLocalStream() {
      return localStream;
    },
    getStatus() {
      return status;
    },
    getLastError() {
      return lastError;
    },
    isConnected() {
      return Boolean(realtimeClient);
    },
  };
})();
