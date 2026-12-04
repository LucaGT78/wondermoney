import assert from "node:assert/strict";

import type { AxiosInstance } from "axios";
import { test } from "vitest";

import { getCreateRequisition } from "../useCreateRequisition";

test("starts a bank link with a POST and answers the consent URL", async () => {
  const requests: { method: string; url: string }[] = [];
  const record = (method: string) => async (url: string) => {
    requests.push({ method, url });
    return { data: { redirectUrl: "https://bank.example/consent" } };
  };
  const apiClient = { get: record("get"), post: record("post") } as unknown as AxiosInstance;

  const started = await getCreateRequisition("UFQ6OkJhbmNvIEV4ZW1wbG8", apiClient);

  assert.deepEqual(requests, [{ method: "post", url: "/v1/banking/bank/UFQ6OkJhbmNvIEV4ZW1wbG8/start" }]);
  assert.deepEqual(started, { redirectUrl: "https://bank.example/consent" });
});
