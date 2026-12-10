// Fit screenshots in capture order so photo glyphs retain their history.
import { existsSync } from "node:fs";
import { encodeRows } from "./row-frames.mjs";
import { createNativeCellWorker, nativeCellBinary } from "./native-cells.mjs";
import { on } from "node:events";
import { Worker, parentPort, workerData } from "node:worker_threads";
import { decodePng } from "./png.mjs";
import { composeFrame } from "./render.mjs";
import { SNAP_ON, applySnap, planSnap } from "./snap.mjs";

export function fitCellFrame(state, { png, texts, photos, top, rowPatch, ...options }) {
  if (!state.memory || state.top !== top) {
    state.memory = {};
    state.top = top;
  }
  const img = decodePng(Buffer.isBuffer(png) ? png : Buffer.from(png.buffer, png.byteOffset, png.byteLength));
  const anchors = SNAP_ON ? planSnap(img, Math.round(options.cellHeight), texts, photos) : null;
  const fitted = anchors ? applySnap(anchors, img, texts, photos) : { img, texts, photos };
  const frame = composeFrame(fitted.img, fitted.texts, {
    ...options, photos: fitted.photos, memory: state.memory, painter: state.painter ??= {},
    lines: rowPatch ? true : options.lines,
    raster: !rowPatch && !options.truecolor,
  });
  if (rowPatch) {
    // Only a frame accepted by the host can be a base. Resizes, dropped
    // captures and restarted workers can otherwise leave the two sides apart.
    const previous = state.base?.version === rowPatch.base ? state.base : undefined;
    const update = encodeRows(previous, frame, rowPatch.version);
    state.base = update.state;
    return update.frame;
  }
  if (options.truecolor) {
    frame.styled = frame.lines;
    delete frame.lines;
    delete frame.cells;
  }
  return frame;
}

export function createJsCellWorker() {
  const worker = new Worker(new URL(import.meta.url), {workerData: "fit-cells"});
  const replies = on(worker, "message", {close: ["exit"]});
  return {
    async paint(request) {
      worker.postMessage(request);
      const { value, done } = await replies.next();
      if (done) throw Error("Cell renderer closed");
      return value[0];
    },
    close() { void worker.terminate(); },
  };
}

export function createCellWorker({rowPatches = false, binary = nativeCellBinary, timeoutMs, onFallback} = {}) {
  if (!rowPatches || SNAP_ON || process.env.MCP_APPS_CLI_CELL_ENGINE === "js" || !existsSync(binary)) {
    return createJsCellWorker();
  }
  let engine = createNativeCellWorker(binary, timeoutMs);
  let native = true, closed = false;
  let tail = Promise.resolve();
  async function paint(request) {
    if (closed) throw Error("Cell worker closed");
    try {
      return await engine.paint(request);
    } catch (error) {
      if (closed || !native) throw error;
      engine.close();
      native = false;
      onFallback?.(error);
      engine = createJsCellWorker();
      return engine.paint(request);
    }
  }
  return {
    paint(request) {
      const result = tail.then(() => paint(request));
      tail = result.catch(() => {});
      return result;
    },
    close() { closed = true; engine.close(); },
  };
}

if (workerData === "fit-cells") {
  const state = {};
  parentPort.on("message", request => parentPort.postMessage(fitCellFrame(state, request)));
}
