import { useMemo, useSyncExternalStore } from "react";

/**
 * Edits shown on screen before the server has confirmed them.
 *
 * Each edit is a pure function layered over the last data the server sent, so
 * nothing is ever written into the query cache (or saved on the device) until
 * the server has it. Dropping a failed edit therefore undoes exactly that edit
 * and leaves any others in place.
 *
 * The store lives outside React so an edit survives leaving the page it was
 * made on, and a failure still shows up wherever the person is by then.
 */
type PendingEdit = {
  id: number;
  /** The query the edit changes, as `editTarget(queryKey)`. */
  target: string;
  status: "saving" | "saved";
  apply: (data: never) => unknown;
};

export type FailedEdit = {
  id: number;
  /** What was being saved, e.g. "New round in Friday night". */
  label: string;
  message: string;
};

let nextEditId = 1;
let pendingEdits: PendingEdit[] = [];
let failedEdits: FailedEdit[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function editTarget(queryKey: readonly unknown[]): string {
  return JSON.stringify(queryKey);
}

export function beginEdit<TData>(
  target: string,
  apply: (data: TData) => TData,
): number {
  const id = nextEditId++;
  pendingEdits = [...pendingEdits, { id, target, status: "saving", apply }];
  emit();
  return id;
}

/** The server has it. `apply` replaces the edit's function (real ids in hand). */
export function confirmEdit<TData>(
  id: number,
  apply?: (data: TData) => TData,
): void {
  pendingEdits = pendingEdits.map((edit) =>
    edit.id === id
      ? { ...edit, status: "saved", apply: apply ?? edit.apply }
      : edit,
  );
  emit();
}

export function failEdit(id: number, label: string, message: string): void {
  pendingEdits = pendingEdits.filter((edit) => edit.id !== id);
  failedEdits = [...failedEdits, { id, label, message }];
  emit();
}

export function dismissFailedEdit(id: number): void {
  failedEdits = failedEdits.filter((edit) => edit.id !== id);
  emit();
}

export function savedEditIds(target: string): number[] {
  return pendingEdits
    .filter((edit) => edit.target === target && edit.status === "saved")
    .map((edit) => edit.id);
}

export function isSavingTo(target: string): boolean {
  return pendingEdits.some(
    (edit) => edit.target === target && edit.status === "saving",
  );
}

/** Drops confirmed edits once fresh server data already includes them. */
export function clearEdits(ids: number[]): void {
  const done = new Set(ids);
  pendingEdits = pendingEdits.filter((edit) => !done.has(edit.id));
  emit();
}

export function resetEditsForTests(): void {
  pendingEdits = [];
  failedEdits = [];
  playerIdByTempId.clear();
  emit();
}

/** Server data with every pending edit for `queryKey` layered on top. */
export function useWithPendingEdits<TData>(
  queryKey: readonly unknown[],
  data: TData | undefined,
): TData | undefined {
  const edits = useSyncExternalStore(subscribe, () => pendingEdits);
  const target = editTarget(queryKey);
  return useMemo(() => {
    if (data === undefined) {
      return undefined;
    }
    return edits
      .filter((edit) => edit.target === target)
      .reduce<TData>(
        (current, edit) => edit.apply(current as never) as TData,
        data,
      );
  }, [data, edits, target]);
}

/** True while an edit is unconfirmed or not yet part of the loaded data. */
export function useHasPendingEdits(queryKey: readonly unknown[]): boolean {
  const target = editTarget(queryKey);
  return useSyncExternalStore(subscribe, () =>
    pendingEdits.some((edit) => edit.target === target),
  );
}

export function useFailedEdits(): FailedEdit[] {
  return useSyncExternalStore(subscribe, () => failedEdits);
}

/*
 * Players created on this screen get a temporary negative id until the server
 * replies with the real one. Writes run one at a time, so by the time a later
 * write needs the id it is known, or the creation failed.
 */
const playerIdByTempId = new Map<number, number>();
let nextTempPlayerId = -1;

export function createTempPlayerId(): number {
  return nextTempPlayerId--;
}

export function setRealPlayerId(tempId: number, realId: number): void {
  playerIdByTempId.set(tempId, realId);
}

/** The real id when known; the same id otherwise. */
export function resolvePlayerId(id: number): number {
  return playerIdByTempId.get(id) ?? id;
}

/** Closing the tab while a save is on its way would lose it: ask first. */
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (event) => {
    if (pendingEdits.some((edit) => edit.status === "saving")) {
      event.preventDefault();
    }
  });
}
