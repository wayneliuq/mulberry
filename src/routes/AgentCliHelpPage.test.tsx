import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AgentCliHelpPage } from "./AgentCliHelpPage";

describe("AgentCliHelpPage", () => {
  it("explains setup with only the admin password variable and no secret", () => {
    const { container } = render(
      <MemoryRouter>
        <AgentCliHelpPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Agent CLI" })).toBeInTheDocument();
    expect(container.textContent).toContain("MULBERRY_ADMIN_PASSWORD=<admin password>");
    expect(container.textContent).toContain("npm run -s agent -- help");
    expect(screen.getByRole("link", { name: "Back to admin" })).toHaveAttribute("href", "/admin?tab=tools");
    expect(
      screen.getByRole("link", { name: /Full command reference/ }),
    ).toHaveAttribute("href", expect.stringContaining("docs/agent-cli.md"));
  });
});
