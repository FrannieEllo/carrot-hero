import { nodeResolve } from "@rollup/plugin-node-resolve";
import copy from "rollup-plugin-copy";

module.exports = {
  input: "index.js",
  output: {
    dir: "dist",
  },
  plugins: [
    copy({
      targets: [{ src: ["index.html", "assets", "editor.html", "editor", "levels", "vendor", "level-schema.js", "level-loader.js", "arcade.css"], dest: "dist" }],
    }),
    nodeResolve(),
  ],
};