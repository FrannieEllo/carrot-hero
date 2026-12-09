import { defineConfig } from "vite";
import levelPublisher from "./vite-plugin-level-publisher.js";

export default defineConfig({
  plugins: [levelPublisher()],
});
