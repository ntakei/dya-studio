import { render, screen } from "@testing-library/react";
import { HomePage } from "../HomePage";

describe("HomePage", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
  });

  // Keypad_Duo Studio hides the developer resources card (see
  // docs/keypad-duo-customizations.md).
  it("shows the welcome heading without developer guide links", () => {
    render(<HomePage />);

    expect(
      screen.getByRole("heading", { name: "Welcome to Keypad_Duo Studio" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Developer Guide" }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Read the note article" }),
    ).toBeNull();
  });
});
