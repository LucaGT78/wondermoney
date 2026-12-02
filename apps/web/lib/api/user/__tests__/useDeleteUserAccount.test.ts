import assert from "node:assert/strict";

import { test } from "vitest";

import { deleteUserAccount } from "../useDeleteUserAccount";

test("deletes the authenticated user account via /v1/user/me", async () => {
  const requests: Array<{
    url: string;
    config?: { headers: { "x-totp-code": string } };
  }> = [];
  const apiClient = {
    delete: async (
      url: string,
      config?: { headers: { "x-totp-code": string } },
    ) => {
      requests.push({ url, config });
      return { data: {} };
    },
  };

  await deleteUserAccount({}, apiClient);

  assert.deepEqual(requests, [{ url: "/v1/user/me", config: undefined }]);
});

test("sends the trimmed authenticator code in x-totp-code when provided", async () => {
  const requests: Array<{
    url: string;
    config?: { headers: { "x-totp-code": string } };
  }> = [];
  const apiClient = {
    delete: async (
      url: string,
      config?: { headers: { "x-totp-code": string } },
    ) => {
      requests.push({ url, config });
      return { data: {} };
    },
  };

  await deleteUserAccount({ totpCode: " 123456 " }, apiClient);

  assert.deepEqual(requests, [
    { url: "/v1/user/me", config: { headers: { "x-totp-code": "123456" } } },
  ]);
});
