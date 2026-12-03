import { useMutation } from "@tanstack/react-query";

import api from "../api";

export interface DeleteUserAccountInput {
  totpCode?: string;
}

type DeleteUserAccountApiClient = {
  delete: (
    url: string,
    config?: { headers: { "x-totp-code": string } },
  ) => Promise<unknown>;
};

export async function deleteUserAccount(
  input: DeleteUserAccountInput = {},
  apiClient: DeleteUserAccountApiClient = api,
) {
  const code = input.totpCode?.trim();
  return apiClient.delete(
    "/v1/user/me",
    code ? { headers: { "x-totp-code": code } } : undefined,
  );
}

const useDeleteUserAccount = () => {
  return useMutation({
    mutationFn: (input: DeleteUserAccountInput = {}) =>
      deleteUserAccount(input),
  });
};

export default useDeleteUserAccount;
