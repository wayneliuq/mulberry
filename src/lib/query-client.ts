import { QueryClient } from "@tanstack/react-query";

/** How long loaded data is kept, in memory and saved on the device. */
export const SAVED_DATA_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 10_000,
      // Revisited pages show the last data at once while they reload it.
      gcTime: SAVED_DATA_MAX_AGE_MS,
    },
    mutations: {
      retry: 0,
    },
  },
});
