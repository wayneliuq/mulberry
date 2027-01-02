import { useState, type FormEvent } from "react";
import { copy } from "../ui/copy";
import { useAdminSession } from "./AdminSessionContext";

/** Admin password form, shared by the Games and Admin pages. */
export function AdminSignInForm({ onSignedIn }: { onSignedIn?: () => void }) {
  const { error, isSubmitting, login, status } = useAdminSession();
  const [passwordInput, setPasswordInput] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passwordInput.trim()) {
      return;
    }
    if (await login(passwordInput.trim())) {
      setPasswordInput("");
      onSignedIn?.();
    }
  }

  return (
    <form className="stack-sm" onSubmit={handleSubmit}>
      <label className="stack-xs" htmlFor="admin-password">
        <span>{copy.editMode.passwordLabel}</span>
        <input
          id="admin-password"
          name="admin-password"
          type="password"
          autoComplete="current-password"
          value={passwordInput}
          onChange={(event) => setPasswordInput(event.target.value)}
          placeholder={copy.editMode.passwordPlaceholder}
        />
      </label>
      {error ? <p className="form-error">{error}</p> : null}
      {status === "checking" ? (
        <p className="muted">{copy.editMode.checkingSession}</p>
      ) : null}
      <button
        type="submit"
        className="primary-button"
        disabled={isSubmitting || status === "checking"}
      >
        {copy.editMode.unlock}
      </button>
    </form>
  );
}
