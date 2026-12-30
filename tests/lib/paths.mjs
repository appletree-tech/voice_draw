import path from "node:path";
import { fileURLToPath } from "node:url";

export const TESTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_ROOT = path.resolve(TESTS_DIR, "..");
export const TMP_DIR = path.join(TESTS_DIR, ".tmp");
export const FAKE_CAPTURE_WAV = path.join(TMP_DIR, "tone-220.wav");
