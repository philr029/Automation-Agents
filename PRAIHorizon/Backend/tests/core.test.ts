import test from "node:test";
import assert from "node:assert/strict";
import { handle, MemoryStore, providerSize, sniffImage, decodeBase64, type Deps, type Env } from "../supabase/functions/horizon-ai/core.ts";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64");
const KEY: Env = { OPENAI_API_KEY: "test-key-not-real" };

interface Call { url: string; init: RequestInit }

function setup(reply: () => Response | Promise<Response> = () => Response.json({ data: [{ b64_json: "aGVsbG8=" }] })) {
  const calls: Call[] = [];
  const logs: unknown[] = [];
  const deps: Deps = {
    store: new MemoryStore(),
    fetch: (async (url: string, init: RequestInit) => { calls.push({ url: String(url), init }); return reply(); }) as typeof fetch,
    now: () => new Date("2026-12-18T10:15:30Z"),
    clientAddress: "203.0.113.7",
    log: (event, detail) => logs.push({ event, ...detail }),
  };
  return { deps, calls, logs };
}

function post(body: unknown, headers: Record<string, string> = {}, path = "/functions/v1/horizon-ai/v1/generate") {
  return new Request(`https://example.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const good = { prompt: "Misty pine forest at dawn", negativePrompt: "", width: 1290, height: 2796, variations: 1, seed: null, referenceImage: null };

test("a valid request reaches the provider and returns the app's reply shape", async () => {
  const { deps, calls } = setup();
  const reply = await handle(post({ ...good, negativePrompt: "text, logos" }), KEY, deps);
  assert.equal(reply.status, 200);
  assert.deepEqual(await reply.json(), { images: [{ image: "aGVsbG8=", seed: null }] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.openai.com/v1/images/generations");
  const sent = JSON.parse(calls[0].init.body as string);
  assert.equal(sent.size, "1024x1536");
  assert.equal(sent.n, 1);
  assert.match(sent.prompt, /Avoid: text, logos$/);
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer test-key-not-real");
});

test("the provider key never appears in a response or a log line", async () => {
  const { deps, logs } = setup(() => Response.json({ error: { code: "invalid_api_key" } }, { status: 401 }));
  const reply = await handle(post(good), KEY, deps);
  assert.equal(reply.status, 503, "a bad server key must not look like the app being refused");
  assert.ok(!(await reply.text()).includes("test-key-not-real"));
  assert.ok(!JSON.stringify(logs).includes("test-key-not-real"));
});

test("prompts and images are not logged", async () => {
  const { deps, logs } = setup();
  await handle(post({ ...good, referenceImage: PNG }), KEY, deps);
  const text = JSON.stringify(logs);
  assert.ok(!text.includes("Misty") && !text.includes(PNG));
});

test("without a provider key nothing is generated", async () => {
  const { deps, calls } = setup();
  const reply = await handle(post(good), {}, deps);
  assert.equal(reply.status, 503);
  assert.equal(calls.length, 0);
});

test("invalid input is rejected with a message before any provider call", async () => {
  const { deps, calls } = setup();
  const cases: unknown[] = [
    "not json", [], { ...good, prompt: "   " }, { ...good, prompt: "x".repeat(2001) }, { ...good, width: 0 },
    { ...good, height: 9000 }, { ...good, width: 12.5 }, { ...good, variations: 0 },
    { ...good, referenceImage: "!!!" }, { ...good, referenceImage: Buffer.from("plain text, not an image").toString("base64") },
  ];
  for (const body of cases) {
    const reply = await handle(post(body), KEY, deps);
    assert.ok(reply.status === 400 || reply.status === 422, JSON.stringify(body).slice(0, 60));
    assert.equal(typeof ((await reply.json()) as { message: string }).message, "string");
  }
  assert.equal(calls.length, 0);
});

test("a reference image goes to the edits endpoint as a file", async () => {
  const { deps, calls } = setup();
  const reply = await handle(post({ ...good, referenceImage: PNG }), KEY, deps);
  assert.equal(reply.status, 200);
  assert.equal(calls[0].url, "https://api.openai.com/v1/images/edits");
  const form = calls[0].init.body as FormData;
  const file = form.get("image") as File;
  assert.equal(file.type, "image/png");
  assert.equal(file.size, 12);
});

test("variations are capped by MAX_VARIATIONS", async () => {
  const { deps, calls } = setup();
  await handle(post({ ...good, variations: 4 }), { ...KEY, MAX_VARIATIONS: "2" }, deps);
  assert.equal(JSON.parse(calls[0].init.body as string).n, 2);
});

test("the hourly limit applies per caller", async () => {
  const { deps, calls } = setup();
  const env = { ...KEY, CLIENT_HOURLY_LIMIT: "2" };
  assert.equal((await handle(post(good), env, deps)).status, 200);
  assert.equal((await handle(post(good), env, deps)).status, 200);
  const third = await handle(post(good), env, deps);
  assert.equal(third.status, 429);
  assert.equal(third.headers.get("Retry-After"), String(3600 - (15 * 60 + 30)));
  assert.equal((await handle(post(good), env, { ...deps, clientAddress: "198.51.100.9" })).status, 200, "another caller is unaffected");
  assert.equal(calls.length, 3);
});

test("the daily limit stops everyone and is the spending guard", async () => {
  const { deps, calls } = setup();
  const env = { ...KEY, DAILY_IMAGE_LIMIT: "2", CLIENT_HOURLY_LIMIT: "50" };
  assert.equal((await handle(post({ ...good, variations: 2 }), env, deps)).status, 200);
  assert.equal((await handle(post(good), env, { ...deps, clientAddress: "198.51.100.9" })).status, 429);
  assert.equal(calls.length, 1);
});

test("a failed provider call does not use up the allowance", async () => {
  let fail = true;
  const { deps } = setup(() => fail ? new Response("upstream down", { status: 500 }) : Response.json({ data: [{ b64_json: "aGVsbG8=" }] }));
  const env = { ...KEY, CLIENT_HOURLY_LIMIT: "1", DAILY_IMAGE_LIMIT: "1" };
  assert.equal((await handle(post(good), env, deps)).status, 502);
  fail = false;
  assert.equal((await handle(post(good), env, deps)).status, 200);
});

test("provider errors map to the statuses the app understands", async () => {
  const blocked = setup(() => Response.json({ error: { code: "moderation_blocked", message: "secret provider detail" } }, { status: 400 }));
  const a = await handle(post(good), KEY, blocked.deps);
  assert.equal(a.status, 422);
  const message = ((await a.json()) as { message: string }).message;
  assert.match(message, /safety system/);
  assert.ok(!message.includes("secret provider detail"));

  const busy = setup(() => new Response("{}", { status: 429, headers: { "Retry-After": "12" } }));
  const b = await handle(post(good), KEY, busy.deps);
  assert.equal(b.status, 429);
  assert.equal(b.headers.get("Retry-After"), "12");

  const slow = setup(() => { throw Object.assign(new Error("timed out"), { name: "TimeoutError" }); });
  assert.equal((await handle(post(good), KEY, slow.deps)).status, 504);

  const empty = setup(() => Response.json({ data: [] }));
  assert.equal((await handle(post(good), KEY, empty.deps)).status, 502);
});

test("access tokens, when configured, are required", async () => {
  const { deps, calls } = setup();
  const env = { ...KEY, ACCESS_TOKENS: "alpha-token, beta-token" };
  assert.equal((await handle(post(good), env, deps)).status, 401);
  assert.equal((await handle(post(good, { Authorization: "Bearer wrong" }), env, deps)).status, 401);
  assert.equal(calls.length, 0);
  assert.equal((await handle(post(good, { Authorization: "Bearer beta-token" }), env, deps)).status, 200);
});

test("routing: unknown paths, wrong methods and upscaling", async () => {
  const { deps, calls } = setup();
  assert.equal((await handle(post(good, {}, "/v1/other"), KEY, deps)).status, 404);
  assert.equal((await handle(new Request("https://example.test/v1/generate"), KEY, deps)).status, 405);
  const upscale = await handle(post({ image: PNG, factor: 2 }, {}, "/v1/upscale"), KEY, deps);
  assert.equal(upscale.status, 422);
  assert.equal(calls.length, 0);
});

test("helpers", () => {
  assert.equal(providerSize(1290, 2796), "1024x1536");
  assert.equal(providerSize(2796, 1290), "1536x1024");
  assert.equal(providerSize(2048, 2048), "1024x1024");
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffImage(new Uint8Array([0x47, 0x49, 0x46])), null);
  assert.equal(decodeBase64("abc"), null);
});
