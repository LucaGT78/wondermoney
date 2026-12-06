import assert from "node:assert/strict";

import { afterEach, test, vi } from "vitest";

const reads = vi.hoisted(() => ({ fail: false }));

// The real files are read, unless a test makes every read fail as a missing file would.
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    readFile: vi.fn((...args: Parameters<typeof actual.readFile>) =>
      reads.fail
        ? Promise.reject(
            Object.assign(new Error("ENOENT: no such file or directory, open"), { code: "ENOENT" }),
          )
        : actual.readFile(...args),
    ),
  };
});

afterEach(() => {
  reads.fail = false;
});

/** A fresh copy of the module, so no test sees another's kept assets. */
async function freshModule() {
  vi.resetModules();
  return import("./render-og-image");
}

test("the fonts and the logo the image is drawn with are files in the app", async () => {
  const { loadOgImageAssets } = await freshModule();

  const assets = await loadOgImageAssets();

  assert.ok(assets.fontRegular.byteLength > 10_000);
  assert.ok(assets.fontBold.byteLength > 10_000);
  assert.match(assets.logoDataUri, /^data:image\/png;base64,./u);
});

test("the asset paths stay inside the app, out of the hoisted node_modules", async () => {
  const { OG_IMAGE_ASSET_FILES } = await freshModule();

  for (const file of Object.values(OG_IMAGE_ASSET_FILES)) {
    assert.doesNotMatch(file, /node_modules|\.\./u);
  }
});

test("a failed read is not kept: the next image reads the files again", async () => {
  const { loadOgImageAssets } = await freshModule();
  reads.fail = true;

  await assert.rejects(loadOgImageAssets(), /ENOENT/u);

  reads.fail = false;
  const assets = await loadOgImageAssets();
  assert.ok(assets.fontRegular.byteLength > 0);
});

test("a successful read is kept for the next image", async () => {
  const { loadOgImageAssets } = await freshModule();
  const { readFile } = await import("node:fs/promises");
  const first = await loadOgImageAssets();
  const readsAfterFirst = vi.mocked(readFile).mock.calls.length;

  const second = await loadOgImageAssets();

  assert.equal(second, first);
  assert.equal(vi.mocked(readFile).mock.calls.length, readsAfterFirst);
});
