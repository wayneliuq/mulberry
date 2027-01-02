import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useBasketballSeasonRollover } from "../basketball/useBasketballSeasonRollover";
import { copy } from "../ui/copy";
import { IconGlyph, type IconGlyphName } from "../ui/IconGlyph";
import { Sheet } from "../ui/Sheet";
import { useAdminSession } from "./AdminSessionContext";

type ToolRowProps = {
  icon: IconGlyphName;
  title: string;
  detail: string;
  disabled?: boolean;
} & ({ to: string } | { onClick: () => void });

/** One admin function: a link to its page, or a button that opens its sheet. */
function ToolRow({ icon, title, detail, disabled, ...target }: ToolRowProps) {
  const content = (
    <>
      <IconGlyph name={icon} size={22} className="row-button-icon" />
      <span className="row-button-main">
        <strong>{title}</strong>
        <span className="muted">{detail}</span>
      </span>
      <IconGlyph name="chevron-right" size={18} />
    </>
  );

  return (
    <li>
      {"to" in target ? (
        <Link to={target.to} className="row-button">
          {content}
        </Link>
      ) : (
        <button
          type="button"
          className="row-button"
          disabled={disabled}
          onClick={target.onClick}
        >
          {content}
        </button>
      )}
    </li>
  );
}

function ToolGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="stack-xs">
      <h2 className="row-list-title">{title}</h2>
      <ul className="row-list">{children}</ul>
    </section>
  );
}

/** Admin functions that are not about one player. Add new ones as rows here. */
export function ToolsPanel({ onSignIn }: { onSignIn: () => void }) {
  const { isAdmin, logout } = useAdminSession();
  const [confirmingSeason, setConfirmingSeason] = useState(false);
  const rollover = useBasketballSeasonRollover();
  const text = copy.admin;

  return (
    <div className="stack-lg">
      <ToolGroup title={text.seasonsGroup}>
        <ToolRow
          icon="basketball"
          title={text.startSeason}
          detail={rollover.isSuccess ? text.seasonStarted : text.startSeasonDetail}
          disabled={!isAdmin}
          onClick={() => {
            rollover.reset();
            setConfirmingSeason(true);
          }}
        />
      </ToolGroup>

      <ToolGroup title={text.accessGroup}>
        {isAdmin ? (
          <ToolRow
            icon="lock"
            title={copy.editMode.signOut}
            detail={copy.editMode.signedIn}
            onClick={logout}
          />
        ) : (
          <ToolRow
            icon="unlock"
            title={text.signIn}
            detail={text.signInDetail}
            onClick={onSignIn}
          />
        )}
        <ToolRow
          icon="terminal"
          title={text.agentCliLink}
          detail={copy.agentCli.subtitle}
          to="/admin/agent-cli"
        />
      </ToolGroup>

      {confirmingSeason && isAdmin ? (
        <Sheet
          title={text.startSeasonTitle}
          onClose={() => setConfirmingSeason(false)}
        >
          <p className="sheet-text">{text.startSeasonConfirm}</p>
          {rollover.error ? (
            <p className="form-error">{rollover.error.message}</p>
          ) : null}
          <button
            type="button"
            className="primary-button"
            disabled={rollover.isPending}
            onClick={() =>
              rollover.mutate(undefined, {
                onSuccess: () => setConfirmingSeason(false),
              })
            }
          >
            {rollover.isPending ? "Starting season…" : text.startSeasonAction}
          </button>
        </Sheet>
      ) : null}
    </div>
  );
}
