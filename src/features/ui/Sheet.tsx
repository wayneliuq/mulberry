import { useEffect, useId, useRef, type ReactNode } from "react";
import { copy } from "./copy";
import { IconGlyph } from "./IconGlyph";

type SheetProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
};

/** Panel that slides over the bottom of the screen for one focused task. */
export function Sheet({ title, onClose, children }: SheetProps) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement;
    sheetRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    };
  }, []);

  return (
    <div
      className="modal-backdrop sheet-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={sheetRef}
        className="modal-card sheet stack-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="space-between">
          <h2 id={titleId} className="sheet-title">
            {title}
          </h2>
          <button
            type="button"
            className="sheet-close"
            aria-label={copy.common.close}
            onClick={onClose}
          >
            <IconGlyph name="close" size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
