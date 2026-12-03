import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

test("resolveAuthorizedParties allows Vercel preview aliases for the project and rejects foreign origins", async () => {
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_URL: process.env.VERCEL_URL,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
    AUTHORIZED_PARTIES: process.env.AUTHORIZED_PARTIES
  };

  try {
    process.env.NODE_ENV = "production";
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_URL = "momentum-todo-git-ui-sapphire-ruki-diazs-projects.vercel.app";
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "momentumtodo.vercel.app";
    process.env.AUTHORIZED_PARTIES = "https://momentumtodo.vercel.app";

    // Bust ESM module cache with query string so env changes take effect cleanly
    const authMod = await import(`../server/auth.js?t=${Date.now()}`);

    const previewReq = new Request("https://momentum-todo-64tmq2mz6-ruki-diazs-projects.vercel.app/api/auth/me", {
      headers: { "x-forwarded-host": "momentum-todo-64tmq2mz6-ruki-diazs-projects.vercel.app" }
    });
    const allowed = authMod.resolveAuthorizedParties(previewReq);
    assert.ok(allowed.includes("https://momentumtodo.vercel.app"));
    assert.ok(allowed.includes("https://momentum-todo-git-ui-sapphire-ruki-diazs-projects.vercel.app"));
    assert.ok(allowed.includes("https://momentum-todo-64tmq2mz6-ruki-diazs-projects.vercel.app"));

    const foreignVercelReq = new Request("https://evil-clone-attacker-projects.vercel.app/api/auth/me", {
      headers: { "x-forwarded-host": "evil-clone-attacker-projects.vercel.app" }
    });
    const foreignAllowed = authMod.resolveAuthorizedParties(foreignVercelReq);
    assert.ok(!foreignAllowed.includes("https://evil-clone-attacker-projects.vercel.app"));

    const spoofSamePrefixReq = new Request("https://momentum-todo-otherteam-projects.vercel.app/api/auth/me", {
      headers: { "x-forwarded-host": "momentum-todo-otherteam-projects.vercel.app" }
    });
    const otherTeamAllowed = authMod.resolveAuthorizedParties(spoofSamePrefixReq);
    assert.ok(!otherTeamAllowed.includes("https://momentum-todo-otherteam-projects.vercel.app"));
  } finally {
    Object.entries(prevEnv).forEach(([k, v]) => {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    });
  }
});

function loadAuthManagerHarness() {
  const storage = new Map<string, string>();
  const toasts: string[] = [];
  let signedOutCalls = 0;
  let signedInCalls = 0;
  let switchToCloudCalls = 0;
  let switchToLocalCalls = 0;
  let meCalls = 0;
  let clerkSignOutCalls = 0;

  const mockSession = {
    id: "sess_1",
    status: "active",
    getToken: async () => "tok_123"
  };

  let fetchHandler: (url: string) => Promise<any> = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      user: { id: "u1", email: "user@example.com", displayName: "Alex" }
    })
  });

  const makeEl = () => ({
    textContent: "",
    innerHTML: "",
    className: "",
    hidden: false,
    disabled: false,
    value: "",
    style: {} as Record<string, string>,
    classList: { add() {}, remove() {}, toggle() { return false; } },
    setAttribute() {},
    addEventListener() {},
    appendChild() {},
    querySelector() { return null; }
  });

  const noopEl = makeEl();
  const mockClerk = {
    session: mockSession as any,
    user: { id: "clerk_1" } as any,
    client: { sessions: [mockSession] } as any,
    async setActive({ session }: { session: string }) {
      mockClerk.session = session ? mockSession : null;
    },
    async signOut() {
      clerkSignOutCalls++;
      mockClerk.session = null;
      mockClerk.user = null;
    }
  };

  const state: any = {
    booting: false,
    workspaceMode: "local",
    cloudStatus: "idle",
    todos: [{ id: "t1" }],
    projects: [],
    cloudSettings: { onboardingCompleted: true }
  };

  const context = vm.createContext({
    console,
    crypto: globalThis.crypto,
    setTimeout,
    clearTimeout,
    state,
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, String(v)),
      removeItem: (k: string) => storage.delete(k)
    },
    document: {
      cookie: "",
      documentElement: { getAttribute: () => "dark" },
      getElementById: () => noopEl,
      querySelector: () => noopEl,
      querySelectorAll: () => [],
      createElement: () => makeEl(),
      addEventListener() {}
    },
    window: { matchMedia: () => ({ matches: false }) },
    LandingPage: { show() {}, hide() {}, registerCTAHandlers() {} },
    ambientCanvas: { pauseForHidden() {}, resumeForVisible() {} },
    OnboardingManager: { open() {} },
    WorkspaceRepository: {
      isCloud: () => state.workspaceMode === "cloud",
      async switchToCloud() {
        switchToCloudCalls++;
        state.workspaceMode = "cloud";
        state.cloudStatus = "connected";
      },
      async switchToLocal() {
        switchToLocalCalls++;
        state.workspaceMode = "local";
        state.cloudStatus = "idle";
      }
    },
    render() {},
    showToast(msg: string) { toasts.push(msg); },
    fetch: async (url: string) => {
      if (url === "/api/auth/me") meCalls++;
      return fetchHandler(url);
    },
    cardToday: null,
    cardOverdue: null,
    cardCompleted: null,
    cardStreak: null,
    userProfileBtn: null,
    userProfileWrap: null,
    accountMenuHeaderTitle: noopEl,
    accountMenuHeaderSub: noopEl,
    menuSignInBtn: noopEl,
    menuEditProfileBtn: noopEl,
    menuManageAccountBtn: noopEl,
    menuSignOutBtn: noopEl,
    accountMenuBadge: noopEl
  });

  const src = readFileSync(new URL("../public/js/account.js", import.meta.url), "utf8");
  vm.runInContext(`${src}\nglobalThis.__AuthManager = AuthManager;`, context);
  const AuthManager = (context as any).__AuthManager;
  AuthManager.clerk = mockClerk;
  const origOut = AuthManager.setSignedOutState.bind(AuthManager);
  AuthManager.setSignedOutState = () => {
    signedOutCalls++;
    return origOut();
  };
  const origIn = AuthManager.setSignedInState.bind(AuthManager);
  AuthManager.setSignedInState = (u: any) => {
    signedInCalls++;
    return origIn(u);
  };

  return {
    AuthManager,
    mockClerk,
    state,
    storage,
    setFetchHandler(fn: (url: string) => Promise<any>) {
      fetchHandler = fn;
    },
    counters: () => ({
      signedOutCalls,
      signedInCalls,
      switchToCloudCalls,
      switchToLocalCalls,
      meCalls,
      clerkSignOutCalls,
      toasts
    })
  };
}

test("AuthManager never reports authenticated without an active Clerk session and clears stale user on 401", async () => {
  const h = loadAuthManagerHarness();

  // Stale currentUser with null clerk.session must report false
  h.AuthManager.status = "signed_in";
  h.AuthManager.currentUser = { id: "u1", email: "user@example.com" };
  h.mockClerk.session = null;
  assert.equal(h.AuthManager.isAuthenticated(), false);

  // Restore session and fail /api/auth/me with 401 -> must clear currentUser, sign out dead Clerk session, and setSignedOutState
  h.mockClerk.session = { id: "sess_bad", status: "active", getToken: async () => "bad_tok" };
  h.setFetchHandler(async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { message: "Unauthorized: token-invalid-authorized-parties" } })
  }));

  await h.AuthManager.syncUserWithBackend(h.mockClerk.session, { isInteractiveSignIn: true });
  assert.equal(h.AuthManager.currentUser, null);
  assert.equal(h.AuthManager.status, "signed_out");
  assert.equal(h.AuthManager.isAuthenticated(), false);
  assert.equal(h.mockClerk.session, null);
  assert.ok(h.counters().clerkSignOutCalls >= 1);
  assert.ok(h.counters().signedOutCalls >= 1);
});

test("AuthManager coalesces concurrent sync calls and resumes an existing Clerk session without forcing OTP", async () => {
  const h = loadAuthManagerHarness();

  // Fire overlapping sync calls for the same session -> /api/auth/me runs only once
  await Promise.all([
    h.AuthManager.syncUserWithBackend(h.mockClerk.session, { isInteractiveSignIn: true }),
    h.AuthManager.syncUserWithBackend(h.mockClerk.session, { isInteractiveSignIn: false })
  ]);

  assert.equal(h.counters().meCalls, 1);
  assert.equal(h.AuthManager.isAuthenticated(), true);
  assert.equal(h.storage.get("momentum-workspace-intent"), "cloud");

  // Simulate earlier signed-out state while Clerk browser session still exists -> openSignIn resumes silently without modal
  h.AuthManager.status = "signed_out";
  h.AuthManager.currentUser = null;
  await h.AuthManager.openSignIn();
  assert.equal(h.AuthManager.isAuthenticated(), true);
  assert.equal(h.counters().meCalls, 2);
});
