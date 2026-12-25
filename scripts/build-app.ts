import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "fs";
import { basename, join } from "path";

const ROOT = join(import.meta.dir, "..");
const FRONTEND = join(ROOT, "apps/frontend");
const DIST = join(ROOT, "dist");

const tauriConfig = JSON.parse(
  readFileSync(join(FRONTEND, "src-tauri/tauri.conf.json"), "utf8"),
);
const { productName, version } = tauriConfig;

// Installers can only be made on the system they are for.
const isWindows = process.platform === "win32";
const bundle = isWindows ? "msi" : "app";
const output = isWindows
  ? `msi/${productName}_${version}_x64_en-US.msi`
  : `macos/${productName}.app`;

const { exitCode } = Bun.spawnSync(
  ["bun", "x", "tauri", "build", "--bundles", bundle],
  { cwd: FRONTEND, stdio: ["inherit", "inherit", "inherit"] },
);
if (exitCode !== 0) process.exit(exitCode);

const source = join(FRONTEND, "src-tauri/target/release/bundle", output);
if (!existsSync(source)) {
  console.error(`The build finished, but ${source} does not exist.`);
  process.exit(1);
}
const target = join(DIST, basename(source));
mkdirSync(DIST, { recursive: true });
rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });
console.log(`\nDone: ${target}`);
