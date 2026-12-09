import { afterAll, afterEach, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

// Mount the actual gate with synthetic browser/auth adapters, never a real token.
let authenticated = true;
let loading = false;
let token: string | null = "synthetic-dedicated-token";
let signInFails = false;
const events: string[] = [];
const signIn = async (provider: string, args: { token: string }) => {
  expect(provider).toBe("sso");
  expect(args.token).toBe("synthetic-dedicated-token");
  events.push("exchange");
  if (signInFails) throw new Error("Synthetic invalid token");
  events.push("fresh-session");
};
const navigate = (path: string) => {
  events.push(path);
};
mock.module("@convex-dev/auth/react", () => ({
  useAuthActions: () => ({ signIn }),
}));
mock.module("convex/react", () => ({
  useConvexAuth: () => ({ isAuthenticated: authenticated, isLoading: loading }),
}));
mock.module("react-router-dom", () => ({
  useSearchParams: () => [
    new URLSearchParams(token ? { sso_token: token } : {}),
  ],
  useNavigate: () => navigate,
  Outlet: () => createElement("div", { "data-outlet": true }),
}));
const { SSOGate } = await import("../src/components/SSOGate");
const originalWindow = (globalThis as any).window;
const originalAct = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = originalAct;
});
afterEach(() => {
  (globalThis as any).window = originalWindow;
  authenticated = true;
  loading = false;
  token = "synthetic-dedicated-token";
  signInFails = false;
  events.length = 0;
});
function browser() {
  (globalThis as any).window = {
    location: {
      href: "https://example.invalid/dashboard?sso_token=synthetic-dedicated-token&keep=1",
    },
    history: {
      replaceState: (_state: unknown, _title: string, url: string) => {
        expect(url).not.toContain("sso_token");
        expect(url).toContain("keep=1");
        events.push("clean-url");
      },
    },
  };
}
test("authenticated old/deleted-session browser consumes explicit SSO before business routes", async () => {
  browser();
  let renderer: any;
  await act(async () => {
    renderer = create(createElement(SSOGate));
  });
  expect(events).toEqual([
    "clean-url",
    "exchange",
    "fresh-session",
    "/dashboard",
  ]);
  expect(renderer.toJSON().props["data-outlet"]).toBe(true);
  await act(async () => renderer.unmount());
});
test("invalid explicit SSO cleans URL and navigates to safe login recovery", async () => {
  browser();
  signInFails = true;
  const originalError = console.error;
  console.error = () => {};
  let renderer: any;
  try {
    await act(async () => {
      renderer = create(createElement(SSOGate));
    });
    expect(events).toEqual(["clean-url", "exchange", "/login"]);
    await act(async () => renderer.unmount());
  } finally {
    console.error = originalError;
  }
});
test("no explicit token does not exchange existing authenticated session", async () => {
  browser();
  token = null;
  let renderer: any;
  await act(async () => {
    renderer = create(createElement(SSOGate));
  });
  expect(events).toEqual([]);
  await act(async () => renderer.unmount());
});
test("auth initialization waits without mounting an outlet or consuming token", async () => {
  browser();
  loading = true;
  let renderer: any;
  await act(async () => {
    renderer = create(createElement(SSOGate));
  });
  expect(events).toEqual([]);
  expect(JSON.stringify(renderer.toJSON())).not.toContain("data-outlet");
  await act(async () => renderer.unmount());
});
