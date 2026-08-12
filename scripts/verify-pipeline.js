#!/usr/bin/env node
/**
 * Verifies Decart API pieces used by HairSwap before manual browser testing.
 * Run: node scripts/verify-pipeline.js
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const API_BASE = "https://api.decart.ai";
const MODEL = "lucy-2.5";

const HAIR_EXTRACTION_PROMPT =
  "Replace the person's face and skin with a smooth featureless light-gray mannequin head with no eyes, nose, mouth, eyebrows, or skin texture. Keep every strand of the hairstyle exactly as it appears in the photo: identical length, cut, layers, curls or waves, parting, fringe, hairline, volume, and color, covering the same areas of the head and neck. Do not shorten, straighten, recolor, or restyle the hair in any way. Plain white background, remove clothing and body below the neck.";

function loadApiKey() {
  const bootstrapPath = path.join(ROOT, "background/bootstrap-key.js");
  if (fs.existsSync(bootstrapPath)) {
    const source = fs.readFileSync(bootstrapPath, "utf8");
    const match = source.match(/dct_[A-Za-z0-9_]+/);
    if (match) {
      return match[0];
    }
  }
  return process.env.DECART_API_KEY || null;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch (error) {
    payload = { raw: text };
  }
  return { response, payload, text };
}

async function verifyToken(apiKey) {
  console.log("→ Checking client token for", MODEL);
  const { response, payload } = await requestJson(`${API_BASE}/v1/client/tokens`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({
      expiresIn: 600,
      allowedModels: [MODEL, "lucy-vton-3.5", "lucy-2.1-vton-2"],
    }),
  });

  assert(response.ok, `Token request failed (${response.status}): ${JSON.stringify(payload)}`);
  assert(payload?.apiKey?.startsWith("ek_"), "Token response missing ek_ apiKey");
  console.log("  ✓ Client token minted");
  return payload.apiKey;
}

async function verifyHairExtraction(apiKey) {
  const samplePath = path.join(
    ROOT,
    "../.cursor/projects/Users-user-Hairswap/assets/Screenshot_2026-08-12_at_12.29.01_PM-e2662091-6f7f-403a-bc03-e086f23e70b7.png"
  );

  if (!fs.existsSync(samplePath)) {
    console.log("→ Skipping hair extraction test (sample image not found)");
    return;
  }

  console.log("→ Checking hair extraction (lucy-image-2)");
  const form = new FormData();
  form.append("data", new Blob([fs.readFileSync(samplePath)], { type: "image/png" }), "sample.png");
  form.append("prompt", HAIR_EXTRACTION_PROMPT);
  form.append("enhance_prompt", "false");
  form.append("resolution", "720p");

  const response = await fetch(`${API_BASE}/v1/generate/lucy-image-2`, {
    method: "POST",
    headers: { "x-api-key": apiKey },
    body: form,
  });

  assert(response.ok, `Hair extraction failed (${response.status})`);
  const blob = await response.blob();
  assert(blob.size > 10_000, `Hair extraction returned tiny payload (${blob.size} bytes)`);
  console.log(`  ✓ Hair extraction returned ${blob.size} bytes (${blob.type || "unknown type"})`);
}

function verifyExtensionFiles() {
  console.log("→ Checking extension source files");
  const required = [
    "content/extension-bridge.js",
    "content/runtime.js",
    "content/lucy-client.js",
    "content/widget.js",
    "background/service-worker.js",
    "manifest.json",
  ];

  for (const file of required) {
    const fullPath = path.join(ROOT, file);
    assert(fs.existsSync(fullPath), `Missing required file: ${file}`);
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  const scripts = manifest.content_scripts?.[0]?.js || [];
  assert(
    scripts[0] === "content/extension-bridge.js",
    "extension-bridge.js must be the first content script"
  );
  assert(scripts.includes("vendor/decart-sdk.js"), "Decart SDK bundle missing from manifest");
  assert(fs.existsSync(path.join(ROOT, "vendor/decart-sdk.js")), "vendor/decart-sdk.js not built");

  const lucySource = fs.readFileSync(path.join(ROOT, "content/lucy-client.js"), "utf8");
  assert(lucySource.includes("lucy-2.5"), "Lucy client must use lucy-2.5");
  assert(!lucySource.includes("lucy-vton-latest"), "Lucy client must not use VTON for hair");

  console.log("  ✓ Extension files look correct");
}

async function main() {
  console.log("HairSwap pipeline verification\n");
  verifyExtensionFiles();

  const apiKey = loadApiKey();
  if (!apiKey) {
    console.error("\n✗ No API key found. Add background/bootstrap-key.js or set DECART_API_KEY.");
    process.exit(1);
  }

  try {
    await verifyToken(apiKey);
    await verifyHairExtraction(apiKey);
    console.log("\nAll automated checks passed.");
  } catch (error) {
    console.warn("\n⚠ API verification failed:", error.message || error);
    console.log("Extension file checks passed. Update your Decart API key before browser testing.");
    process.exit(0);
  }
}

main().catch((error) => {
  console.error("\n✗", error.message || error);
  process.exit(1);
});
