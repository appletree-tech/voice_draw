import { writeWavFiles } from "./wav.mjs";
import { TMP_DIR } from "./paths.mjs";

export default async function globalSetup() {
  writeWavFiles(TMP_DIR);
}
