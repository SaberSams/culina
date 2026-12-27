import {
  cpSync,
  existsSync,
  mkdirSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const run = (args, cwd) => {
  if (process.env.npm_execpath && /npm-cli\.js$/.test(process.env.npm_execpath))
    return execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
      cwd,
      stdio: "inherit",
    });
  if (process.platform === "win32") throw Error("On Windows invoke npm run starter:export");
  return execFileSync("npm", args, { cwd, stdio: "inherit" });
};
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const archiveName = (pkg) =>
  pkg.name.replace(/^@/, "").replace("/", "-") + "-" + pkg.version + ".tgz";
const archiveSpec = (pkg) => "file:culina-packages/" + archiveName(pkg);

export function exportStarter(destination) {
  const parent = realpathSync(dirname(resolve(destination)));
  const target = join(parent, basename(resolve(destination)));
  const rel = relative(realpathSync(root), target);
  if (
    !rel ||
    !(rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) ||
    existsSync(target)
  )
    throw Error("Choose a new directory outside Culina");
  const template = join(root, "starter");
  const manifest = read(join(template, "package.json"));
  const packageDirs = readdirSync(join(root, "packages"));
  const locals = packageDirs.map((folder) => {
    const cwd = join(root, "packages", folder);
    return { cwd, manifest: read(join(cwd, "package.json")) };
  });
  for (const { cwd, manifest: pkg } of locals) {
    if (manifest.dependencies[pkg.name] !== pkg.version || !existsSync(join(cwd, "dist")))
      throw Error("Build all packages and align the exact starter pins first");
    // Only the independent copy consumes archives. Keep the workspace manifest intact.
    manifest.dependencies[pkg.name] = archiveSpec(pkg);
  }
  mkdirSync(target);
  try {
    cpSync(join(root, "LICENSE"), join(target, "LICENSE"));
    writeFileSync(join(target, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
    cpSync(join(root, "scripts/standalone/package-lock.json"), join(target, "package-lock.json"));
    // Copy only known source paths (never local .env, .npmrc, .next, node_modules or secrets).
    for (const entry of [
      "app",
      "lib",
      "scripts",
      "tsconfig.json",
      "next.config.mjs",
      ".env.example",
      ".gitignore",
      "README.md",
    ])
      cpSync(join(template, entry), join(target, entry), {
        recursive: true,
        filter: (source) => {
          const name = basename(source);
          if (lstatSync(source).isSymbolicLink())
            throw Error("Starter source may not include symlinks");
          return (
            !["node_modules", ".next", ".npmrc"].includes(name) &&
            (!name.startsWith(".env") || name === ".env.example")
          );
        },
      });
    cpSync(join(root, "scripts/standalone/vercel.json"), join(target, "vercel.json"));
    const archives = join(target, "culina-packages");
    mkdirSync(archives);
    const lock = read(join(target, "package-lock.json"));
    let refresh = false;
    for (const { cwd, manifest: pkg } of locals) {
      const file = archiveName(pkg);
      run(["pack", "--ignore-scripts", "--pack-destination", archives], cwd);
      if (!existsSync(join(archives, file))) throw Error("Package archive not found");
      const entry = "node_modules/" + pkg.name;
      const integrity =
        "sha512-" +
        createHash("sha512")
          .update(readFileSync(join(archives, file)))
          .digest("base64");
      if (
        lock.packages[entry]?.integrity !== integrity ||
        lock.packages[entry]?.resolved !== archiveSpec(pkg)
      ) {
        delete lock.packages[entry];
        refresh = true;
      }
    }
    if (refresh) {
      // Preserve the locked public dependency graph; refresh only current packed workspace artifacts.
      writeFileSync(join(target, "package-lock.json"), JSON.stringify(lock, null, 2) + "\n");
      run(
        ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"],
        target,
      );
    }
    console.log("Standalone starter with exact packed artifacts and lockfile created:", target);
    return target;
  } catch (error) {
    rmSync(target, { recursive: true, force: true });
    throw error;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3)
    throw Error("Usage: node scripts/create-starter.mjs /path/to/new-app");
  exportStarter(process.argv[2]);
}
