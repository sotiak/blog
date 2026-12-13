/**
 * Create a new post directory from the checked-in template.
 *
 * ```sh
 * pnpm new -- '<TITLE>' '<SLUG>'
 * ```
 *
 * The post directory keeps the `YYYYMMDD-slug` format. The template file stays
 * outside Astro's content collection glob because its name starts with `_`.
 */

import {
  CONTENT_POSTS_DIR,
  POST_TEMPLATE_PATH,
  buildPostDirName,
  generatePostId,
  isValidSlug,
  parsePostSource,
  renderPostTemplate,
} from "@blog/content";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const [rawTitle, slug] = args;

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

if (!rawTitle || !slug) {
  fail("Usage: pnpm new -- '<TITLE>' '<SLUG>'");
}

const title = rawTitle.trim();

if (title.length === 0) {
  fail("Title must not be empty.");
}

if (/[\r\n]/.test(title)) {
  fail("Title must be a single line.");
}

if (!isValidSlug(slug)) {
  fail(
    `Invalid slug: "${slug}". Use lowercase letters, digits and single hyphens.`,
  );
}

const now = new Date();
const dirName = buildPostDirName(now, slug);
const targetDir = path.join(repositoryRoot, CONTENT_POSTS_DIR, dirName);
const targetFile = path.join(targetDir, "index.md");

const exists = await fs
  .access(targetDir)
  .then(() => true)
  .catch(() => false);

if (exists) {
  fail(`Target directory already exists: ${CONTENT_POSTS_DIR}/${dirName}`);
}

const templatePath = path.join(repositoryRoot, POST_TEMPLATE_PATH);
const template = await fs.readFile(templatePath, "utf8");

const content = renderPostTemplate(template, {
  title,
  created: now.toISOString(),
  id: generatePostId(),
});

const parsed = parsePostSource(content);
if (!parsed.ok) {
  fail(`Rendered template is invalid: ${parsed.error}`);
}

await fs.mkdir(targetDir, { recursive: true });
await fs.writeFile(targetFile, content);

console.log(path.relative(repositoryRoot, targetFile));
