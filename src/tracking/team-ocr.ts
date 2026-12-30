import createCore from "tesseract.js-core/tesseract-core-lstm.wasm.js";
import english from "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url";
import { gunzipSync } from "fflate";

// One worker per screenshot. Only the two static, same-origin assets load.
// Neither the image nor any recognized text belongs in persistent storage.
self.onmessage = async ({ data }: MessageEvent<Uint8Array>) => {
  try {
    const [core, language] = await Promise.all([createCore(), fetch(english, { redirect: "error" })]);
    if (!language.ok) throw Error();
    const bytes = new Uint8Array(await language.arrayBuffer());
    core.FS.writeFile("/eng.traineddata", bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes);
    core.FS.writeFile("/input", data);
    const reader = new core.TessBaseAPI();
    try {
      // The English integer model uses the LSTM engine. A cropped vertical
      // list is one block, even when a line has separate name and HP columns.
      core.FS.writeFile("/config", new TextEncoder().encode("tessedit_pageseg_mode 6\nuser_defined_dpi 220\n"));
      if (reader.Init(null, "eng", 1, "/config") !== 0) throw Error();
      if (reader.SetImageFile(1, 0) !== 0) throw Error();
      self.postMessage({ text: reader.GetUTF8Text().trim() });
    } finally {
      reader.End();
    }
  } catch {
    self.postMessage({ failed: true });
  }
};
