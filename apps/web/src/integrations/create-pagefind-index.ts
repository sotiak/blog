import type { AstroIntegration } from "astro";
import { createReadStream } from "node:fs";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createIndex } from "pagefind";

const DEV_INDEX_FILE = "pagefind-dev-index.json";

const CONTENT_TYPES = new Map([
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".wasm", "application/wasm"],
]);

const contentTypeFor = (file: string): string =>
  CONTENT_TYPES.get(path.extname(file)) ?? "application/octet-stream";

/**
 * Reads the Pagefind bundle location recorded by the last build.
 *
 * Returns undefined when no build has run yet, so the dev server can fall
 * through to a 404 and the search page can explain that an index is missing.
 */
const readBundleDir = async (
  manifestPath: string,
): Promise<string | undefined> => {
  try {
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
      dir?: unknown;
    };

    if (typeof manifest.dir !== "string") return undefined;
    await access(path.join(manifest.dir, "pagefind.js"));
    return manifest.dir;
  } catch {
    return undefined;
  }
};

/**
 * Create the Pagefind index after each build.
 *
 * The dev server also serves the index from the last build, so search can be
 * tried without deploying. While `astro dev` runs it keeps using that index;
 * rebuild to pick up content changes.
 *
 * @see https://pagefind.app/docs/node-api/
 */
const createPagefindIndex = (): AstroIntegration => {
  let manifestPath = "";

  return {
    name: "create-pagefind-index",
    hooks: {
      "astro:config:done": ({ config }) => {
        manifestPath = path.join(
          fileURLToPath(config.cacheDir),
          DEV_INDEX_FILE,
        );
      },
      "astro:build:done": async ({ dir, logger }) => {
        logger.info("Creating pagefind index...");

        const { index } = await createIndex();
        if (!index) {
          logger.error("Failed to create pagefind index");
          return;
        }

        const outputDir = path.join(fileURLToPath(dir), "pagefind");
        await index.addDirectory({ path: fileURLToPath(dir) });
        await index.writeFiles({ outputPath: outputDir });

        try {
          await mkdir(path.dirname(manifestPath), { recursive: true });
          await writeFile(manifestPath, JSON.stringify({ dir: outputDir }));
        } catch (error) {
          logger.warn(
            `Could not record the Pagefind index for dev: ${String(error)}`,
          );
        }

        logger.info("Pagefind index output to " + outputDir);
      },
      "astro:server:setup": ({ server }) => {
        let bundleDir: string | undefined;

        server.middlewares.use((request, response, next) => {
          if (!request.url?.startsWith("/pagefind/")) {
            next();
            return;
          }

          void (async () => {
            try {
              bundleDir ??= await readBundleDir(manifestPath);
              if (!bundleDir) {
                next();
                return;
              }

              const pathname = decodeURIComponent(
                new URL(request.url ?? "/", "http://localhost").pathname,
              );
              const root = path.resolve(bundleDir);
              const file = path.resolve(
                root,
                pathname.slice("/pagefind/".length),
              );

              if (!file.startsWith(`${root}${path.sep}`)) {
                next();
                return;
              }

              await access(file);

              response.setHeader("Content-Type", contentTypeFor(file));
              if (request.method === "HEAD") {
                response.end();
                return;
              }

              createReadStream(file).pipe(response);
            } catch {
              next();
            }
          })();
        });
      },
    },
  };
};

export default createPagefindIndex;
