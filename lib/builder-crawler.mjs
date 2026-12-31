import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blocked.addSubnet(address, prefix, "ipv4");
// Only globally routable unicast is eligible. Special-use ranges are excluded
// even within 2000::/3. IPv4-mapped addresses are rejected separately.
for (const [address, prefix] of [
  ["2001:db8::", 32], ["2001::", 23], ["2002::", 16], ["3fff::", 20],
]) blocked.addSubnet(address, prefix, "ipv6");

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family !== 6 || !/^[23]/i.test(address)) return false;
  return !blocked.check(address, "ipv6");
}

export function validateUrl(input) {
  const url = new URL(input);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port ||
      isIP(url.hostname.replace(/^\[|\]$/g, "")) || !url.hostname.includes(".") ||
      /(?:^|\.)(?:localhost|local|internal|localhost\.localdomain)$/i.test(url.hostname) ||
      url.hostname.endsWith(".")) throw new Error("Website address is not allowed");
  url.hash = "";
  return url;
}

export async function resolvePublic(hostname, resolver = lookup) {
  const addresses = await resolver(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new Error("Website does not resolve exclusively to public addresses");
  }
  return addresses[0];
}

const MAX_BYTES = 500_000;
const MAX_PAGES = 6;
const PAGE_TIMEOUT_MS = 5_000;
const TOTAL_TIMEOUT_MS = 25_000;
const keywords = /about|services?|products?|pricing|prices?|faq|contact|hours|locations?|areas?|team|menu|treatments?/i;

async function fetchOne(url, signal) {
  const { address, family } = await Promise.race([
    resolvePublic(url.hostname),
    new Promise((_, reject) => {
      if (signal.aborted) reject(new Error("Website scan timed out"));
      else signal.addEventListener("abort", () => reject(new Error("Website scan timed out")), { once: true });
    }),
  ]);
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, {
      method: "GET", signal, agent: false, family,
      headers: { "User-Agent": "EnActionBot/1.0 (+https://enaction.ai)", Accept: "text/html", "Accept-Encoding": "identity" },
      // Pin the actual connection to the address checked above. Host and TLS
      // certificate verification still use the original hostname.
      lookup: (_host, _options, callback) => callback(null, address, family),
    }, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400) {
        response.destroy();
        return resolve({ redirect: response.headers.location });
      }
      if (status !== 200 || !/^text\/html(?:\s*;|$)/i.test(response.headers["content-type"] ?? "") ||
          ![undefined, "identity"].includes(response.headers["content-encoding"]) ||
          Number(response.headers["content-length"] ?? 0) > MAX_BYTES) {
        response.destroy();
        return reject(new Error("Website returned unsupported content"));
      }
      let size = 0;
      const chunks = [];
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_BYTES) response.destroy(new Error("Website response too large"));
        else chunks.push(chunk);
      });
      response.on("error", reject);
      response.on("end", () => resolve({ html: Buffer.concat(chunks).toString("utf8") }));
    });
    request.on("error", reject);
    request.end();
  });
}

export async function fetchPage(input, origin, signal, load = fetchOne) {
  let url = validateUrl(input);
  for (let redirects = 0; redirects <= 3; redirects++) {
    if (url.origin !== origin) throw new Error("Cross-origin redirects are not allowed");
    const result = await load(url, AbortSignal.any([signal, AbortSignal.timeout(PAGE_TIMEOUT_MS)]));
    if (result.html !== undefined) return { url: url.href, html: result.html };
    if (!result.redirect || redirects === 3) throw new Error("Invalid or excessive redirects");
    url = validateUrl(new URL(result.redirect, url).href);
  }
  throw new Error("Invalid redirect");
}

export function pageText(html) {
  return html.replace(/<(script|style|noscript|svg|nav|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"').replace(/\s+/g, " ").trim().slice(0, 12_000);
}

export function discoverLinks(html, base) {
  const links = new Set();
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const url = validateUrl(new URL(match[1], base).href);
      if (url.origin !== base.origin || !keywords.test(`${url.pathname} ${match[2]}`)) continue;
      if (/\.(?:pdf|jpe?g|png|gif|zip|mp4)$/i.test(url.pathname)) continue;
      url.search = "";
      if (url.href !== base.href) links.add(url.href);
    } catch { /* Ignore untrusted links. */ }
  }
  return [...links].slice(0, MAX_PAGES - 1);
}

export async function crawlWebsite(input, { maxPages = MAX_PAGES } = {}) {
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_PAGES) throw new Error("Invalid page limit");
  const base = validateUrl(input);
  const signal = AbortSignal.timeout(TOTAL_TIMEOUT_MS);
  const home = await fetchPage(base.href, base.origin, signal);
  const pages = [{ url: home.url, text: pageText(home.html) }];
  const links = discoverLinks(home.html, new URL(home.url)).slice(0, maxPages - 1);
  for (const link of links) {
    if (signal.aborted) throw new Error("Website scan timed out");
    try {
      const page = await fetchPage(link, base.origin, signal);
      if (!pages.some((p) => p.url === page.url)) pages.push({ url: page.url, text: pageText(page.html) });
    } catch (error) {
      if (signal.aborted) throw error;
      // A broken secondary page does not discard the homepage.
    }
  }
  return pages.filter((page) => page.text.length >= 80);
}
