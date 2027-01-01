import {
  dismissFailedEdit,
  useFailedEdits,
} from "../../lib/optimistic/pendingEdits";
import { copy } from "./copy";

/** Edits that were shown but could not be saved, on whatever page is open. */
export function FailedEditsBanner() {
  const failedEdits = useFailedEdits();
  if (failedEdits.length === 0) {
    return null;
  }
  return (
    <div className="failed-edits-banner stack-sm" role="alert">
      {failedEdits.map((edit) => (
        <div key={edit.id} className="inline-actions space-between">
          <p className="form-error">
            {copy.failedEdits.notSaved(edit.label, edit.message)}
          </p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => dismissFailedEdit(edit.id)}
          >
            {copy.failedEdits.dismiss}
          </button>
        </div>
      ))}
    </div>
  );
}
