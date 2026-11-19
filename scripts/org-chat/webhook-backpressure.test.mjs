import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const nativeRequire = createRequire(import.meta.url);
const ts = nativeRequire("typescript");

function createFixture() {
  const changes = [];
  const db = {
    run(query, params = []) {
      changes.push({ query, params });
    },
    queryOne() {
      return { consecutive_failures: 0, active: 1 };
    },
  };
  const original = readFileSync(new URL("../../src/services/api/events/WebhookOutboundService.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(original, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;
  const fakeRequire = (specifier) => {
    if (specifier === "crypto") return nativeRequire("node:crypto");
    if (specifier.includes("dbSchema")) return { apiDb: () => db, apiTablesExist: () => true };
    if (specifier.includes("EventHub")) return { canReceive: () => true };
    if (specifier.includes("settings")) return { getApiSettingBool: () => true };
    if (specifier.includes("netGuard")) return { guardedRequest: () => { throw Error("test must not send requests"); } };
    if (specifier.includes("secretBox")) return { decryptSecret: () => "fixture-secret", encryptSecret: x => x };
    if (specifier.includes("types")) return { ApiError: Error };
    throw Error("unexpected import " + specifier);
  };
  const scope = { exports: {} };
  new Function("exports", "module", "require", compiled)(scope.exports, scope, fakeRequire);
  const Service = scope.exports.WebhookOutboundService;
  const instance = new Service({ subscribe() { return () => {}; } }, { principalForKey: () => null });
  return { instance, changes };
}

const delivery = (ago = 10_000, attempt = 10) => ({
  id: "dlv_fixture", url: "http://127.0.0.1:19200/webhook", secret: "fixture-secret",
  allow_private: 1, subscription_id: "sub_fixture", attempt,
  created_at: Date.now() - ago, event_type: "message.received",
  payload_json: "{}", status: "pending",
});

test("HTTP 429 keeps the event queued and does not count toward disabling the webhook", async () => {
  const { instance, changes } = createFixture();
  instance.post = async () => ({ ok: false, status: 429, body: "busy", error: "HTTP 429" });
  const input = delivery();
  const before = Date.now();
  const stopDraining = await instance.deliver(input);
  assert.equal(stopDraining, true);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].params[0], "pending");
  assert.equal(changes[0].params[1], input.attempt + 1);
  assert.equal(changes[0].params[2], 429);
  assert.match(changes[0].params[4], /hàng đợi đang bận/);
  assert.ok(changes[0].params[5] >= before + 30_000);
  assert.ok(instance.cooldown.get(input.url) >= before + 30_000);
});

test("HTTP 429 older than 15 minutes remains visible as a failed delivery for manual review", async () => {
  const { instance, changes } = createFixture();
  instance.post = async () => ({ ok: false, status: 429, body: "busy", error: "HTTP 429" });
  const stop = await instance.deliver(delivery(16 * 60_000, 30));
  assert.equal(stop, true);
  assert.equal(changes[0].params[0], "failed");
  assert.equal(changes[0].params[5], null);
  assert.match(changes[0].params[4], /cần nhân viên kiểm tra/);
  assert.equal(changes.length, 1);
});

test("unrelated webhook URLs keep the original HTTP 429 failure accounting", async () => {
  const { instance, changes } = createFixture();
  instance.post = async () => ({ ok: false, status: 429, body: "busy", error: "HTTP 429" });
  const external = { ...delivery(2_000, 0), url: "https://example.org/hooks/customer" };
  const stop = await instance.deliver(external);
  assert.equal(stop, false);
  assert.equal(changes[0].params[0], "pending");
  assert.ok(changes.some(x => x.query.includes("consecutive_failures = consecutive_failures + 1")));
});

test("non-backpressure delivery failures keep the existing bounded retry and failure counter", async () => {
  const { instance, changes } = createFixture();
  instance.post = async () => ({ ok: false, status: 503, body: "", error: "HTTP 503" });
  const stop = await instance.deliver(delivery(2_000, 0));
  assert.equal(stop, false);
  assert.equal(changes[0].params[0], "pending");
  assert.equal(changes[0].params[2], 503);
  assert.ok(changes.some(x => x.query.includes("consecutive_failures = consecutive_failures + 1")));
});