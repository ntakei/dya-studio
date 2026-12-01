import {
  commitKeymapFile,
  extractFirmwareFiles,
  fetchKeymapFile,
} from "../github";

function jsonResponse(body: unknown, status = 200): Response {
  // jsdom has no fetch `Response` constructor; github.ts only reads
  // ok / status / statusText / json(), so a structural stub is enough.
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    json: async () => body,
  } as unknown as Response;
}

describe("fetchKeymapFile", () => {
  it("decodes the base64 contents response and returns the sha", async () => {
    const text = "/ {\n    keymap { };\n};\n";
    const base64 = Buffer.from(text, "utf8").toString("base64");
    const fetchFn = jest.fn(async () =>
      jsonResponse({ content: base64, sha: "abc123" }),
    ) as unknown as typeof fetch;

    const result = await fetchKeymapFile("token", fetchFn);
    expect(result).toEqual({ content: text, sha: "abc123" });
    const [url, init] = (fetchFn as jest.Mock).mock.calls[0];
    expect(url).toContain("/contents/config/keymap.keymap");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer token",
    );
  });

  it("throws a GitHubError with the API message on failure", async () => {
    const fetchFn = jest.fn(async () =>
      jsonResponse({ message: "Bad credentials" }, 401),
    ) as unknown as typeof fetch;
    await expect(fetchKeymapFile("token", fetchFn)).rejects.toThrow(
      "GitHub API 401: Bad credentials",
    );
  });
});

describe("commitKeymapFile", () => {
  it("PUTs base64 content with the previous sha", async () => {
    const fetchFn = jest.fn(async () =>
      jsonResponse({ commit: { sha: "deadbeef" } }),
    ) as unknown as typeof fetch;

    const result = await commitKeymapFile("token", "hello", "abc123", fetchFn);
    expect(result).toEqual({ commitSha: "deadbeef" });
    const [, init] = (fetchFn as jest.Mock).mock.calls[0];
    expect(init.method).toBe("PUT");
    const body = JSON.parse(init.body as string) as {
      content: string;
      sha: string;
    };
    expect(body.sha).toBe("abc123");
    expect(Buffer.from(body.content, "base64").toString("utf8")).toBe("hello");
  });
});

describe("extractFirmwareFiles", () => {
  it("picks the left and right UF2 entries", () => {
    const files = {
      "keypad_duo_left-akdk_bt1-zmk.uf2": new Uint8Array([1]),
      "keypad_duo_right-akdk_bt1-zmk.uf2": new Uint8Array([2]),
      "left.config": new Uint8Array([3]),
    };
    const result = extractFirmwareFiles(files);
    expect(result.leftName).toBe("keypad_duo_left-akdk_bt1-zmk.uf2");
    expect(result.rightName).toBe("keypad_duo_right-akdk_bt1-zmk.uf2");
    expect(result.left).toEqual(new Uint8Array([1]));
    expect(result.right).toEqual(new Uint8Array([2]));
  });

  it("throws when a side is missing", () => {
    expect(() =>
      extractFirmwareFiles({ "left.uf2": new Uint8Array([1]) }),
    ).toThrow();
  });
});
