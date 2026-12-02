import { stripBasePath, withBasePath } from "../routing";

describe("stripBasePath", () => {
  it("is the identity without a base", () => {
    expect(stripBasePath("/keymap", "")).toBe("/keymap");
    expect(stripBasePath("/", "")).toBe("/");
  });

  it("strips the serving prefix", () => {
    expect(stripBasePath("/dya-studio", "/dya-studio")).toBe("/");
    expect(stripBasePath("/dya-studio/", "/dya-studio")).toBe("/");
    expect(stripBasePath("/dya-studio/keymap", "/dya-studio")).toBe("/keymap");
    expect(stripBasePath("/dya-studio/firmware-editor", "/dya-studio")).toBe(
      "/firmware-editor",
    );
  });

  it("leaves paths outside the prefix alone", () => {
    expect(stripBasePath("/keymap", "/dya-studio")).toBe("/keymap");
    expect(stripBasePath("/dya-studio2/keymap", "/dya-studio")).toBe(
      "/dya-studio2/keymap",
    );
  });
});

describe("withBasePath", () => {
  it("is the identity without a base", () => {
    expect(withBasePath("/keymap", "")).toBe("/keymap");
    expect(withBasePath("/", "")).toBe("/");
  });

  it("adds the serving prefix", () => {
    expect(withBasePath("/", "/dya-studio")).toBe("/dya-studio/");
    expect(withBasePath("/keymap", "/dya-studio")).toBe("/dya-studio/keymap");
  });

  it("does not double-apply the prefix", () => {
    expect(withBasePath("/dya-studio/keymap", "/dya-studio")).toBe(
      "/dya-studio/keymap",
    );
    expect(withBasePath("/dya-studio", "/dya-studio")).toBe("/dya-studio");
  });

  it("preserves query and hash", () => {
    expect(withBasePath("/keymap?x=1#top", "/dya-studio")).toBe(
      "/dya-studio/keymap?x=1#top",
    );
  });
});
