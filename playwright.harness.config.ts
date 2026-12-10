import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({ ...base, testDir: "./tests/harness-e2e", fullyParallel: false, workers: 1 });
