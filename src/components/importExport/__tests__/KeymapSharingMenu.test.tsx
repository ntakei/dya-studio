import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KeymapSharingMenu } from "../KeymapSharingMenu";
import { LanguageProvider } from "../../../contexts/LanguageContext";
jest.mock("../../../hooks/useAbyssAuth", () => ({
  useAbyssAuth: () => mockAuth,
}));
jest.mock("../../../hooks/useKeymapSharing", () => ({
  useKeymapSharing: () => mockSharing,
}));
const mockAuth = {
  isAuthenticated: false,
  isConfigured: true,
  isLoading: false,
  user: null as unknown,
  login: jest.fn(),
  logout: jest.fn(),
  error: null,
};
const mockSharing = {
  busy: false,
  error: null,
  message: null,
  savedKeymapUrl: null as string | null,
  current: null as unknown,
  keymaps: [] as unknown[],
  changed: false,
  identity: "unsupported",
  review: null as unknown,
  refresh: jest.fn(),
  prepare: jest.fn(),
  confirm: jest.fn(),
  create: jest.fn().mockResolvedValue(true),
  saveFile: jest.fn(),
  fileError: jest.fn(),
  setReview: jest.fn(),
  selectDirection: jest.fn(),
};
function show() {
  render(
    <LanguageProvider>
      <KeymapSharingMenu onApplied={jest.fn()} />
    </LanguageProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save/share keymap" }));
}
beforeEach(() => {
  jest.clearAllMocks();
  localStorage.setItem("dya-studio-language", "en");
  mockAuth.isAuthenticated = false;
  mockAuth.user = null;
  mockSharing.current = null;
  mockSharing.keymaps = [];
  mockSharing.changed = false;
  mockSharing.review = null;
  mockSharing.savedKeymapUrl = null;
});
// Keypad_Duo Studio hides the Keyboard Abyss UI (see
// docs/keypad-duo-customizations.md); only local file actions remain.
it("shows file actions and no Abyss UI while signed out", () => {
  show();
  expect(screen.getByRole("button", { name: "Save to file" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Apply from file" })).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: "Sign in with Abyss" }),
  ).toBeNull();
  expect(screen.queryByRole("link", { name: /Find on Abyss/ })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Save new to Abyss" }),
  ).toBeNull();
  expect(
    screen.queryByText(/Keyboard Abyss is a keymap sharing service/),
  ).toBeNull();
  expect(mockSharing.refresh).not.toHaveBeenCalled();
});

describe("mobile sharing dialog", () => {
  let mobile: boolean;
  let onChange: () => void;
  beforeEach(() => {
    mobile = true;
    const original = (window.matchMedia as jest.Mock).getMockImplementation()!;
    jest.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...original(query),
      matches: query === "(max-width: 639px)" && mobile,
      addEventListener: (_event, listener) => {
        onChange = listener as () => void;
      },
      removeEventListener: jest.fn(),
    }));
  });
  afterEach(() => jest.restoreAllMocks());

  it("offers all signed-out actions and dismisses without writes, returning focus", async () => {
    const user = userEvent.setup();
    show();
    const trigger = screen.getByRole("button", {
      name: "Save/share keymap",
      hidden: true,
    });
    expect(
      screen.getByRole("heading", { name: "Save/share keymap" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Apply from file" }),
    ).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(trigger);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Save/share keymap" });
    await user.click(dialog.previousElementSibling as Element);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mockSharing.prepare).not.toHaveBeenCalled();
    expect(mockSharing.confirm).not.toHaveBeenCalled();
    expect(mockSharing.create).not.toHaveBeenCalled();
  });

  it("switches to a nonmodal popover when resized without refreshing the account again", () => {
    mockAuth.isAuthenticated = true;
    mockAuth.user = { username: "tester" };
    show();
    expect(
      screen.getByRole("heading", { name: "Save/share keymap" }),
    ).toBeVisible();
    act(() => {
      mobile = false;
      onChange();
    });
    expect(
      screen.queryByRole("heading", { name: "Save/share keymap" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save to file" })).toBeEnabled();
    expect(mockSharing.refresh).toHaveBeenCalledTimes(1);
  });
});
