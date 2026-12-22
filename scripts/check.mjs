// Pre-push checks for the static site. Run from anywhere: node scripts/check.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => readFileSync(path.join(root, name), "utf8");
const unique = (values) => [...new Set(values)];
const matches = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1]);

const files = readdirSync(root);
const pages = files.filter((name) => name.endsWith(".html"));
const scripts = files.filter((name) => name.endsWith(".js"));
const css = read("theme.css");
const code = [...pages, ...scripts].map(read).join("\n");
const problems = [];

for (const script of scripts) {
  try {
    execFileSync(process.execPath, ["--check", path.join(root, script)], { stdio: "pipe" });
  } catch (error) {
    problems.push(`${script}: syntax error\n${error.stderr}`);
  }
}

const versions = [];
for (const page of pages) {
  const html = read(page);
  const ids = matches(html, /\sid="([^"]+)"/g);
  for (const id of unique(ids.filter((value, index) => ids.indexOf(value) !== index))) {
    problems.push(`${page}: duplicate id "${id}"`);
  }
  const references = matches(html, /(?:href="#|\sfor="|aria-(?:describedby|labelledby)=")([^"]+)"/g);
  for (const id of unique(references)) {
    if (!ids.includes(id)) problems.push(`${page}: nothing has the id "${id}"`);
  }
  for (const asset of unique(matches(html, /(?:href|src)="\/([^"?#]+)/g))) {
    if (!existsSync(path.join(root, asset))) problems.push(`${page}: missing file /${asset}`);
  }
  if (/\sstyle="|\son\w+="|<style|<script(?![^>]*\ssrc=)/.test(html)) {
    problems.push(`${page}: inline style or script, which the Content Security Policy blocks`);
  }
  versions.push(...matches(html, /\/(?:theme\.css|theme\.js|solar-system\.js|scenes\.js)\?v=(\d+)/g));
}
if (unique(versions).length !== 1) problems.push(`asset versions differ: ${unique(versions).join(", ")}`);

for (const asset of unique(matches(css, /url\("?\/?([^")]+)"?\)/g))) {
  if (!existsSync(path.join(root, asset))) problems.push(`theme.css: missing file ${asset}`);
}
const defined = matches(css, /(--[\w-]+)\s*:/g);
for (const name of unique(matches(css, /var\((--[\w-]+)/g))) {
  if (!defined.includes(name)) problems.push(`theme.css: undefined variable ${name}`);
}
const classNames = matches(css.replace(/url\([^)]*\)/g, ""), /\.([a-z][\w-]+)/g);
for (const name of unique(classNames)) {
  if (!new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(code)) problems.push(`theme.css: unused class .${name}`);
}

if (problems.length > 0) {
  console.error(`FAILED (${problems.length})\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`PASSED: ${pages.length} pages, ${scripts.length} scripts, asset version ${versions[0]}`);
