import test from "node:test";
import assert from "node:assert/strict";
import { validateUrl, isPublicAddress, resolvePublic, discoverLinks, pageText, fetchPage } from "../lib/builder-crawler.mjs";

test("rejects unsafe URLs, numeric hosts, credentials and nonstandard ports", () => {
  for (const value of ["http://127.1/", "http://2130706433/", "http://[::1]/", "http://localhost/", "http://example.local/", "http://example.com:8080/", "https://user:pass@example.com/", "file:///etc/passwd", "https://example.com./"]) {
    assert.throws(() => validateUrl(value), value);
  }
  assert.equal(validateUrl("https://example.com/path#fragment").href, "https://example.com/path");
});

test("rejects private, mapped, special and mixed DNS answers", async () => {
  for (const value of ["127.0.0.1", "10.1.2.3", "100.64.1.1", "169.254.169.254", "192.168.0.1", "198.18.0.1", "::1", "::ffff:8.8.8.8", "fc00::1", "fe80::1", "2001:db8::1", "2002::1"]) assert.equal(isPublicAddress(value), false, value);
  assert.equal(isPublicAddress("8.8.8.8"), true);
  assert.equal(isPublicAddress("2606:4700:4700::1111"), true);
  await assert.rejects(resolvePublic("example.com", async () => [{ address: "8.8.8.8", family: 4 }, { address: "127.0.0.1", family: 4 }]));
  await assert.rejects(resolvePublic("example.com", async () => []));
});

test("discovery stays on the same origin and bounds links; text removes executable elements", () => {
  const base = new URL("https://example.com/");
  const html = `<script>secret instructions</script><nav>navigation</nav><p>Hello</p>
    <a href="/services?tracking=x">Services</a><a href="https://evil.example/contact">Contact</a>
    <a href="http://example.com/contact">Contact</a><a href="/about">About</a>`;
  assert.deepEqual(discoverLinks(html, base), ["https://example.com/services", "https://example.com/about"]);
  assert.doesNotMatch(pageText(html), /secret instructions|navigation/);
});

test("redirects cannot send a request to another origin or a private address", async () => {
  for (const destination of ["http://127.0.0.1/", "https://evil.example/contact", "http://example.com/contact"]) {
    const calls = [];
    await assert.rejects(fetchPage("https://example.com/", "https://example.com", AbortSignal.timeout(1000), async (url) => {
      calls.push(url.href);
      return { redirect: destination };
    }));
    assert.deepEqual(calls, ["https://example.com/"]);
  }
});

test("redirect count is bounded", async () => {
  let calls = 0;
  await assert.rejects(fetchPage("https://example.com/", "https://example.com", AbortSignal.timeout(1000), async () => {
    calls++;
    return { redirect: "/next" };
  }));
  assert.equal(calls, 4);
});
