import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  beginEdit,
  clearEdits,
  confirmEdit,
  editTarget,
  failEdit,
  isSavingTo,
  savedEditIds,
} from "./pendingEdits";

/**
 * Every write shares this scope, so the server receives them one at a time in
 * the order they were made on screen (lock a player, then save a round that
 * leaves them out).
 */
export const ADMIN_WRITE_SCOPE = { id: "admin-write" };

const RETRY_REFRESH_MS = 3_000;
const MAX_RETRY_REFRESH_MS = 30_000;

/**
 * Reloads `queryKey` and then drops the confirmed edits it now includes. Skips
 * the reload while more saves are on their way: the last one does it for all.
 * If the reload fails, confirmed edits stay on screen and it tries again.
 */
export async function settleEdits(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  attempt = 1,
): Promise<void> {
  const target = editTarget(queryKey);
  if (isSavingTo(target)) {
    return;
  }
  const confirmed = savedEditIds(target);
  await queryClient.invalidateQueries({
    queryKey,
    exact: true,
    refetchType: "all",
  });
  const state = queryClient.getQueryState(queryKey);
  if (!state || (state.status === "success" && !state.isInvalidated)) {
    clearEdits(confirmed);
    return;
  }
  if (confirmed.length > 0) {
    setTimeout(
      () => void settleEdits(queryClient, queryKey, attempt + 1),
      Math.min(RETRY_REFRESH_MS * attempt, MAX_RETRY_REFRESH_MS),
    );
  }
}

type OptimisticWriteOptions<TData, TVariables, TResponse> = {
  /** Query whose data the edit changes. */
  queryKey: readonly unknown[];
  /** What is being saved, for the message shown if it fails. */
  label: (variables: TVariables) => string;
  /** Pure: the data as it will look once saved. */
  apply: (data: TData, variables: TVariables) => TData;
  write: (variables: TVariables) => Promise<TResponse>;
  /** Like `apply`, once the server has replied with real ids. */
  applySaved?: (
    data: TData,
    response: TResponse,
    variables: TVariables,
  ) => TData;
  /** Runs at once, e.g. to close the form. */
  onShown?: (variables: TVariables) => void;
  onSaved?: (response: TResponse, variables: TVariables) => void;
  /** Runs after the edit was taken back off the screen. */
  onFailed?: (error: Error, variables: TVariables) => void;
  /** Marks everything else the write touches as stale. */
  refreshOthers?: () => void;
};

/** A mutation that shows its result immediately and undoes it if it fails. */
export function useOptimisticWrite<TData, TVariables = void, TResponse = unknown>(
  options: OptimisticWriteOptions<TData, TVariables, TResponse>,
) {
  const queryClient = useQueryClient();
  return useMutation<TResponse, Error, TVariables, { editId: number }>({
    scope: ADMIN_WRITE_SCOPE,
    // Offline, fail at once and say so, rather than sitting in a queue that
    // would be lost when the tab closes.
    networkMode: "always",
    mutationFn: options.write,
    onMutate: (variables) => {
      const editId = beginEdit<TData>(editTarget(options.queryKey), (data) =>
        options.apply(data, variables),
      );
      options.onShown?.(variables);
      return { editId };
    },
    onSuccess: (response, variables, { editId }) => {
      const { applySaved } = options;
      options.onSaved?.(response, variables);
      confirmEdit<TData>(
        editId,
        applySaved
          ? (data) => applySaved(data, response, variables)
          : undefined,
      );
    },
    onError: (error, variables, context) => {
      if (context) {
        failEdit(context.editId, options.label(variables), error.message);
      }
      options.onFailed?.(error, variables);
    },
    onSettled: () => {
      // Also after a failure: a lost reply can hide a save that did go
      // through, and the reload shows what the server really has.
      void settleEdits(queryClient, options.queryKey);
      options.refreshOthers?.();
    },
  });
}
