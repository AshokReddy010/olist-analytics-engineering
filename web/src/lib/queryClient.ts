import { QueryClient } from "@tanstack/react-query";

/** The data changes only when the pipeline is rebuilt, so answers stay fresh for minutes, not seconds. */
export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5 * 60_000, gcTime: 30 * 60_000, retry: 1, refetchOnWindowFocus: false } },
});
