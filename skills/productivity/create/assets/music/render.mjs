#!/usr/bin/env node
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { extname, join, resolve } from "node:path";
import { buffer } from "node:stream/consumers";
import { promisify } from "node:util";

const STRUDEL = "@strudel/web@1.4.0";
const INSTRUMENTS =
  "https://raw.githubusercontent.com/felixroos/dough-samples/main/vcsl.json";
const TYPES = {
  "": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
};

const run = promisify(execFile);
const [source, output] = process.argv.slice(2).map((path) => resolve(path));
if (!output) {
  console.error("Usage: render.mjs piece.js piece.wav");
  process.exit(2);
}

const cache = join(homedir(), ".cache/create-music");
const strudel = join(cache, "node_modules/@strudel/web/dist");
await mkdir(join(cache, "samples"), { recursive: true });
if (!existsSync(strudel))
  await run("npm", ["install", "--prefix", cache, STRUDEL]);

const problems = [];
const download = async (url, name) => {
  const file = join(cache, "samples", encodeURIComponent(name));
  if (!existsSync(file)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Couldn't download ${url}`);
    await writeFile(file, Buffer.from(await response.arrayBuffer()));
  }
  return readFile(file);
};

const { _base: base, ...instruments } = JSON.parse(
  await download(INSTRUMENTS, "instruments.json"),
);
const encoded = (value) => {
  if (typeof value === "string")
    return encodeURIComponent(decodeURIComponent(value));
  if (Array.isArray(value)) return value.map(encoded);
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, encoded(inner)]),
  );
};

const respond = async (request) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (path === "/piece" && request.method === "PUT") {
    await writeFile(output, await buffer(request));
    return "";
  }
  if (path === "/piece") return readFile(source);
  if (path === "/instruments.json") return JSON.stringify(encoded(instruments));
  if (path.startsWith("/sample/")) {
    const name = decodeURIComponent(path.slice("/sample/".length));
    const url = base + name.split("/").map(encodeURIComponent).join("/");
    return download(url, name);
  }
  if (path.startsWith("/strudel/"))
    return readFile(join(strudel, path.slice("/strudel/".length)));
  return readFile(join(import.meta.dirname, "page.html"));
};

const server = createServer(async (request, response) => {
  try {
    const body = await respond(request);
    const { pathname } = new URL(request.url, "http://localhost");
    response.setHeader(
      "content-type",
      TYPES[extname(pathname)] ?? "application/octet-stream",
    );
    response.end(body);
  } catch (error) {
    problems.push(error.message);
    response.writeHead(500).end();
  }
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));

const browser = (...command) =>
  run("agent-browser", ["--session", `music-${process.pid}`, ...command]);
await rm(output, { force: true });
try {
  await browser("open", `http://127.0.0.1:${server.address().port}/`);
  await browser(
    "wait",
    "--fn",
    "window.musicProblems !== undefined",
    "--timeout",
    "300000",
  );
  const { stdout } = await browser("eval", "window.musicProblems.join('\\n')");
  problems.push(...JSON.parse(stdout).split("\n").filter(Boolean));
} finally {
  await browser("close");
  server.close();
}

console.log([...new Set(problems)].join("\n") || "No problems found");
process.exitCode = problems.length ? 1 : 0;
