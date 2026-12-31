import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
export const timers = new Map();
let timerId = 0;
const { outputFiles } = await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  packages: "external",
  write: false
});
const module = { exports: {} };
runInNewContext(outputFiles[0].text, {
  module,
  exports: module.exports,
  require: (name) => name === "obsidian"
    ? {
      Plugin: class {},
      PluginSettingTab: class {},
      EditorSuggest: class { setInstructions() {} },
      stripHeading: (text) => text.replace(/[!"#$%&()*+,.:;<=>?@^`{|}~/[\]\\\r\n]/g, " ").replace(/\s+/g, " ").trim(),
      stripHeadingForLink: (text) => text.replace(/[:#|^\\\r\n]|%%|\[\[|]]/g, " ").replace(/\s+/g, " ").trim()
    }
    : require(name),
  window: {
    setTimeout: (callback) => { timers.set(++timerId, callback); return timerId; },
    clearTimeout: (id) => timers.delete(id)
  }
});
export const Plugin = module.exports.default;
