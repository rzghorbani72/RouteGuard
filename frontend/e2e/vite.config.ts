import { defineConfig, mergeConfig } from "vite";
import baseConfig from "../vite.config.ts";

export default mergeConfig(baseConfig, defineConfig({
  server: { proxy: { "/api": "http://127.0.0.1:18000" } },
}));
