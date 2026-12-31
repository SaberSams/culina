import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { setupPrompts } from "../scripts/neon-input.ts";

const url =
  "postgresql://owner:synthetic@ep-test-pooler.us-east-2.aws.neon.tech/db?sslmode=require";

function terminal(t) {
  const source = new PassThrough();
  const screen = new PassThrough();
  let text = "";
  screen.on("data", (chunk) => {
    text += chunk;
  });
  const prompts = setupPrompts(source, screen);
  t.after(() => {
    prompts.close();
    assert.doesNotMatch(text, /synthetic|postgresql:/);
  });
  return { source, prompts, output: () => text };
}

test("a pasted newline and an extra Enter leave setup waiting for the user ID", async (t) => {
  const { source, prompts, output } = terminal(t);
  const connection = prompts.connection();
  source.write(url + "\r\n");
  assert.equal((await connection).hostname, "ep-test.us-east-2.aws.neon.tech");
  const owner = prompts.ownerId();
  source.write("\r");
  await setImmediate();
  assert.equal(output().match(/Neon Auth user ID/g)?.length, 2);
  source.write(url + "\r");
  await setImmediate();
  assert.match(output(), /UUID/);
  source.write("00000000-0000-4000-8000-000000000001\r");
  assert.equal(await owner, "00000000-0000-4000-8000-000000000001");
  const answer = prompts.confirm("Prepare", new URL(url), "101", "https://auth.test/db/auth");
  source.write("no\r");
  assert.equal(await answer, false);
});

test("the target stays visible above hidden input and a blank cannot confirm", async (t) => {
  const { source, prompts, output } = terminal(t);
  const result = prompts.confirm("Prepare", new URL(url), "101", "https://auth.test/db/auth");
  const prompt = "Type yes to proceed or no to cancel (hidden), then press Enter.\n";
  assert.equal(
    output(),
    "\nPrepare\nDatabase: ep-test-pooler.us-east-2.aws.neon.tech/db\nAuth: https://auth.test/db/auth\nNeon Auth ID: 101\n" +
      prompt,
  );
  source.write("\r");
  await setImmediate();
  assert.ok(output().endsWith(prompt + prompt));
  source.write("yes\r");
  assert.equal(await result, true);
});

test("invalid pasted URLs retry privately while a bad environment URL fails closed", async (t) => {
  const { source, prompts, output } = terminal(t);
  const bad = url.replace("require", "disable");
  await assert.rejects(prompts.connection(bad));
  const connection = prompts.connection();
  source.write(bad + "\r");
  await setImmediate();
  assert.match(output(), /sslmode=require/);
  source.write(url + "\r");
  assert.equal((await connection).search, "?sslmode=verify-full");
});

test("EOF or Ctrl+C interrupts pending input without supplying a default answer", async (t) => {
  for (const key of ["\u0003", "\u0004"]) {
    const { source, prompts } = terminal(t);
    const pending = prompts.ownerId();
    source.write(key);
    await assert.rejects(pending, /Input closed/);
    await assert.rejects(prompts.ownerId(), /Input closed/);
  }
});
