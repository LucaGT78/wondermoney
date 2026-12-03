import { useMutation, useQueryClient } from "@tanstack/react-query";

import {
  invalidatePortfolioDetail,
  invalidatePortfolios,
} from "@/lib/utils/queryInvalidation";

import api from "../api";

export default function useDeletePortfolio() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (portfolioId: number) =>
      api.delete(`/v1/portfolio/${portfolioId}`),
    onSuccess: () => {
      invalidatePortfolios(queryClient);
      invalidatePortfolioDetail(queryClient);
      void queryClient.invalidateQueries({
        queryKey: ["portfolio-holding-lots"],
      });
      void queryClient.invalidateQueries({ queryKey: ["net-worth"] });
      void queryClient.invalidateQueries({ queryKey: ["net-worth-history"] });
    },
  });
}
