import { fireEvent, render, screen } from "@testing-library/react";
import { HomePage } from "../HomePage";

describe("HomePage", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
  });


  it("links to both keyboard developer guides", () => {
    render(<HomePage />);

    const developerGuide = screen.getByRole("link", {
      name: "Developer Guide",
    });
    expect(developerGuide).toHaveAttribute("href", "/developer-guide");
    expect(
      screen.getByRole("link", { name: "Read the note article" }),
    ).toHaveAttribute("href", "https://note.com/cormoran/n/n888c547fc99b");

    fireEvent.click(developerGuide);
    expect(window.location.pathname).toBe("/developer-guide");
  });

});
