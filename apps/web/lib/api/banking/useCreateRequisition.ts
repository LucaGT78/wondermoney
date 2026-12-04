import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
import type { AxiosInstance } from "axios";

import api from "../api";

export interface GetCreateRequisitionResponse {
  redirectUrl: string;
}

/**
 * Starts a bank link: `POST /v1/banking/bank/:bankId/start` creates a pending connection in the
 * household and answers the bank's consent URL. A write, so household viewers are refused (403
 * `household_read_only`).
 */
export async function getCreateRequisition(
  bankId: string,
  apiClient: AxiosInstance = api,
): Promise<GetCreateRequisitionResponse> {
  const { data } = await apiClient.post<GetCreateRequisitionResponse>(
    `/v1/banking/bank/${bankId}/start`,
  );
  return data;
}

/**
 * The bank-connect screens drive the start with `enabled` and retry it with `refetch`, so it stays
 * a query; every fetch starts a new link, so nothing refetches it on its own.
 */
export default function useCreateRequisition<R = GetCreateRequisitionResponse>(
  bankId: string,
  options?: Omit<
    UseQueryOptions<GetCreateRequisitionResponse, Error, R>,
    "queryKey" | "queryFn"
  >,
) {
  return useQuery({
    queryKey: ["createRequisition", bankId],
    queryFn: () => getCreateRequisition(bankId),
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: false,
    ...options,
  });
}
