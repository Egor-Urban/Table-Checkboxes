// ./esbuild.config.mjs

import esbuild from "esbuild";

const outfile = process.argv[2];
if (!outfile) {
  throw new Error("Run python3 build.py to build the plugin.");
}

await esbuild.build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  outfile,
  format: "cjs",
  platform: "browser",
  target: "es2020",
  external: ["obsidian", "@codemirror/view"],
  sourcemap: false,
});
