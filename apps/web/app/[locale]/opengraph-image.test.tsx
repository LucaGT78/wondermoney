import assert from "node:assert/strict";

import { afterEach, test, vi } from "vitest";

import Image from "./opengraph-image";

const mocked = vi.hoisted(() => ({
  build: vi.fn(async () => new Response("png", { status: 200 })),
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("next-intl/server", () => ({ getTranslations: mocked.getTranslations }));
vi.mock("@/lib/instance-name.server", () => ({ getInstanceName: async () => "WonderMoney" }));
vi.mock("@/lib/og/render-og-image", () => ({ buildOgImageResponse: mocked.build }));

afterEach(() => {
  mocked.build.mockClear();
  mocked.getTranslations.mockClear();
});

function imageFor(locale: string) {
  return Image({ params: Promise.resolve({ locale }) });
}

test("an app locale gets its image", async () => {
  const response = await imageFor("pt");

  assert.equal(response.status, 200);
  assert.equal(mocked.build.mock.calls.length, 1);
  assert.deepEqual(mocked.getTranslations.mock.calls[0], [{ locale: "pt", namespace: "ogImage" }]);
});

test("an unknown locale is a 404, without rendering", async () => {
  const response = await imageFor("xx");

  assert.equal(response.status, 404);
  assert.equal(mocked.build.mock.calls.length, 0);
});

test("a malformed address reaching the route as a locale is a 404", async () => {
  // `/icon.png%3F40fcedb877b8eaa5/opengraph-image`, as Next hands its first segment over.
  for (const locale of ["icon.png?40fcedb877b8eaa5", "icon.png%3F40fcedb877b8eaa5"]) {
    const response = await imageFor(locale);

    assert.equal(response.status, 404);
  }
  assert.equal(mocked.build.mock.calls.length, 0);
});
