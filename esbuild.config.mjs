// ./esbuild.config.mjs

import esbuild from "esbuild";

import { copyFile, lstat, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";

const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
const package_info = JSON.parse(await readFile("package.json", "utf8"));
const build_dir = "build";
const sources = ["manifest.json", "src/plugin/styles.css", "LICENSE"];



async function stat_if_present(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }

    return null;
  }
}



async function main() {
  const { id, version } = manifest;
  if (typeof id !== "string" || !/^[a-z]+(?:-[a-z]+)*$/.test(id)) {
    throw new Error("Invalid plugin ID");
  }
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version) || version !== package_info.version) {
    throw new Error("Manifest and package must have the same valid version");
  }

  const target = join(build_dir, id + "-" + version);
  const target_stat = await stat_if_present(target);
  if ((await stat_if_present(build_dir))?.isSymbolicLink() || (target_stat && !target_stat.isDirectory())) {
    throw new Error("Invalid build directory");
  }

  await mkdir(build_dir, { recursive: true });
  const temporary = await mkdtemp(join(build_dir, ".plugin-"));
  const ready = join(temporary, "ready");
  const previous = join(temporary, "previous");
  let keep_previous = false;

  try {
    await mkdir(ready);
    await esbuild.build({
      entryPoints: ["src/main.ts"],
      bundle: true,
      outfile: join(ready, "main.js"),
      format: "cjs",
      platform: "browser",
      target: "es2020",
      external: ["obsidian", "@codemirror/view"],
      sourcemap: false,
    });
    for (const source of sources) {
      await copyFile(source, join(ready, basename(source)));
    }

    if (target_stat) {
      await rename(target, previous);
      keep_previous = true;
    }
    try {
      await rename(ready, target);
      keep_previous = false;
    } catch (error) {
      if (target_stat) {
        await rename(previous, target);
        keep_previous = false;
      }
      throw error;
    }
  } finally {
    if (!keep_previous) {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  console.log("Plugin build is ready: " + target);
}



await main();
