import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "public", "vad");

fs.mkdirSync(outDir, { recursive: true });

const vadDist = path.join(root, "node_modules", "@ricky0123", "vad-web", "dist");

const vadFiles = [
  "silero_vad_legacy.onnx",
  "silero_vad_v5.onnx",
  "vad.worklet.bundle.min.js",
];

for (const file of vadFiles) {
  const src = path.join(vadDist, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(outDir, file));
  }
}

console.log("Copied VAD assets to public/vad/");
