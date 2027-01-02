import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAdminSession } from "../features/admin/AdminSessionContext";
import { AdminSignInForm } from "../features/admin/AdminSignInForm";
import { PlayersPanel } from "../features/admin/PlayersPanel";
import { ToolsPanel } from "../features/admin/ToolsPanel";
import { copy } from "../features/ui/copy";
import { Sheet } from "../features/ui/Sheet";

const TABS = [
  { id: "players", label: copy.admin.playersTab },
  { id: "tools", label: copy.admin.toolsTab },
] as const;

export function AdminConsolePage() {
  const { isAdmin, status } = useAdminSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const [isSigningIn, setIsSigningIn] = useState(false);
  // In the address, so coming back from a tool's own page lands on Tools.
  const activeTab = searchParams.get("tab") === "tools" ? "tools" : "players";

  return (
    <section className="stack-sm">
      <div className="segmented" role="group" aria-label={copy.admin.tabsLabel}>
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="segmented-button"
            aria-pressed={activeTab === id}
            onClick={() =>
              setSearchParams(id === "tools" ? { tab: id } : {}, { replace: true })
            }
          >
            {label}
          </button>
        ))}
      </div>

      {status === "unauthenticated" ? (
        <div className="view-only-note">
          <span>{copy.admin.viewOnlyNote}</span>
          <button
            type="button"
            className="primary-button"
            onClick={() => setIsSigningIn(true)}
          >
            {copy.admin.signIn}
          </button>
        </div>
      ) : null}

      {activeTab === "tools" ? (
        <ToolsPanel onSignIn={() => setIsSigningIn(true)} />
      ) : (
        <PlayersPanel />
      )}

      {isSigningIn && !isAdmin ? (
        <Sheet title={copy.admin.signIn} onClose={() => setIsSigningIn(false)}>
          <AdminSignInForm onSignedIn={() => setIsSigningIn(false)} />
        </Sheet>
      ) : null}
    </section>
  );
}
