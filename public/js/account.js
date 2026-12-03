/**
 * Momentum — Stat cards, profile menu, auth (Clerk), onboarding, account, privacy, feedback, import.
 * Classic script: shares global scope with the other files in /js, loaded in order by index.html.
 */

// ==========================================================================
// 17. CLICKABLE STAT CARDS & USER PROFILE MENU
// ==========================================================================
function setupStatCards() {
  if (cardToday) {
    cardToday.addEventListener("click", () => setView("today"));
    cardToday.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setView("today");
      }
    });
  }

  if (cardOverdue) {
    cardOverdue.addEventListener("click", () => setView("overdue"));
    cardOverdue.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setView("overdue");
      }
    });
  }

  if (cardCompleted) {
    cardCompleted.addEventListener("click", () => setView("completed"));
    cardCompleted.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setView("completed");
      }
    });
  }

  if (cardStreak) {
    const handleStreak = () => {
      const completedTodos = state.todos.filter((t) => t.completed);
      const streak = calculateStreak(completedTodos);
      showToast(`${streak}-day completion streak! Keep up the momentum.`, 3500, null, "flame");
    };
    cardStreak.addEventListener("click", handleStreak);
    cardStreak.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handleStreak();
      }
    });
  }
}

function setupUserProfileMenu() {
  if (!userProfileBtn || !userProfileWrap) return;

  userProfileBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isOpen = userProfileWrap.classList.toggle("open");
    userProfileBtn.setAttribute("aria-expanded", String(isOpen));
  });

  document.addEventListener("click", (e) => {
    if (!userProfileWrap.contains(e.target)) {
      userProfileWrap.classList.remove("open");
      userProfileBtn.setAttribute("aria-expanded", "false");
    }
  });

  if (menuSignInBtn) {
    menuSignInBtn.addEventListener("click", () => {
      userProfileWrap.classList.remove("open");
      userProfileBtn.setAttribute("aria-expanded", "false");
      AuthManager.openSignIn();
    });
  }

  if (menuEditProfileBtn) {
    menuEditProfileBtn.addEventListener("click", () => {
      userProfileWrap.classList.remove("open");
      userProfileBtn.setAttribute("aria-expanded", "false");
      AuthManager.openProfileEditor();
    });
  }

  if (menuManageAccountBtn) {
    menuManageAccountBtn.addEventListener("click", () => {
      userProfileWrap.classList.remove("open");
      userProfileBtn.setAttribute("aria-expanded", "false");
      AuthManager.openAccountManagement();
    });
  }

  if (menuSignOutBtn) {
    menuSignOutBtn.addEventListener("click", () => {
      userProfileWrap.classList.remove("open");
      userProfileBtn.setAttribute("aria-expanded", "false");
      AuthManager.signOut();
    });
  }

  if (menuToggleThemeBtn) {
    menuToggleThemeBtn.addEventListener("click", () => {
      toggleTheme();
      userProfileWrap.classList.remove("open");
    });
  }

  if (menuExportDataBtn) {
    menuExportDataBtn.addEventListener("click", () => {
      DataStore.exportData();
      userProfileWrap.classList.remove("open");
      showToast("Backup downloaded", 2500, null, "check");
    });
  }

  const menuAccountDataBtn = document.querySelector("#menuAccountDataBtn");
  if (menuAccountDataBtn) {
    menuAccountDataBtn.addEventListener("click", () => {
      userProfileWrap.classList.remove("open");
      userProfileBtn.setAttribute("aria-expanded", "false");
      AccountDataManager.open();
    });
  }

  const menuPrivacyBtn = document.querySelector("#menuPrivacyBtn");
  if (menuPrivacyBtn) {
    menuPrivacyBtn.addEventListener("click", () => {
      userProfileWrap.classList.remove("open");
      userProfileBtn.setAttribute("aria-expanded", "false");
      PrivacyManager.open();
    });
  }

  const menuFeedbackBtn = document.querySelector("#menuFeedbackBtn");
  if (menuFeedbackBtn) {
    menuFeedbackBtn.addEventListener("click", () => {
      userProfileWrap.classList.remove("open");
      userProfileBtn.setAttribute("aria-expanded", "false");
      FeedbackManager.open();
    });
  }

  if (menuClearCompletedBtn) {
    menuClearCompletedBtn.addEventListener("click", () => {
      userProfileWrap.classList.remove("open");
      clearCompleted();
    });
  }
}

// ==========================================================================
// 17B. AUTHENTICATION & CLERK IDENTITY MANAGER (STAGE 4B)
// ==========================================================================
const AuthManager = {
  status: "loading", // "loading" | "signed_out" | "signed_in"
  currentUser: null,  // { id, authProviderId, email, displayName, avatarUrl, createdAt }
  clerk: null,
  publishableKey: null,
  isInitialized: false,
  _syncPromise: null,
  _syncedSessionId: null,
  _syncedUserId: null,
  _verifyingCode: false,
  _handlingExpiry: false,

  // Multi-step Email Code flow state
  flowState: {
    step: 1,           // 1 = Email / Google entry, 2 = Verification code
    mode: null,        // "sign_in_email_code" | "sign_in_reset_code" | "sign_up"
    email: "",
    emailAddressId: null
  },

  isAuthenticated() {
    return this.status === "signed_in" && Boolean(this.currentUser) && Boolean(this.clerk?.session);
  },

  showLanding() {
    this.endBoot();
    const appShellEl = document.getElementById("appShell");
    if (appShellEl) {
      appShellEl.classList.remove("app-shell-visible");
      appShellEl.hidden = true;
    }
    if (typeof ambientCanvas !== "undefined" && ambientCanvas) {
      ambientCanvas.pauseForHidden();
    }
    if (typeof LandingPage !== "undefined") {
      LandingPage.show();
    }
  },

  showAppShell({ booting = false } = {}) {
    if (typeof LandingPage !== "undefined") {
      LandingPage.hide();
    }
    const appShellEl = document.getElementById("appShell");
    if (appShellEl) {
      const wasHidden = appShellEl.hidden;
      appShellEl.classList.add("app-shell-visible");
      appShellEl.hidden = false;
      if (wasHidden) {
        // The sidebar is an off-canvas drawer on mobile, so only choreograph it on desktop.
        const sidebarSel = window.matchMedia("(min-width: 768px)").matches ? ".app-sidebar, " : "";
        Motion.reveal(appShellEl.querySelectorAll(`${sidebarSel}.hero-section, .stats-grid > *, .composer-panel, .controls-panel, .list-panel, .workspace-secondary > .rail-card`));
      }
    }
    if (typeof ambientCanvas !== "undefined" && ambientCanvas) {
      ambientCanvas.resumeForVisible();
    }
    if (booting) {
      this.startBoot();
    } else {
      this.endBoot();
    }
  },

  /**
   * First paint before auth resolves. Picks the most likely screen from what the
   * browser already knows, so visitors never stare at a blank page while ClerkJS
   * downloads. init() still makes the authoritative decision and corrects it.
   */
  paintBootHint() {
    const intent = localStorage.getItem("momentum-workspace-intent");
    // Clerk sets __client_uat to a non-zero timestamp while a session exists,
    // or stores cookieless dev session hints alongside cloud intent.
    const hasSessionHint = /(?:^|;\s*)__client_uat(?:_[^=]*)?=(?!0(?:;|$))\d+/.test(document.cookie);
    if (hasSessionHint || intent === "cloud") {
      this.showAppShell({ booting: true });
    } else if (intent === "local") {
      this.showAppShell();
    } else {
      this.showLanding();
    }
  },

  startBoot() {
    const appShellEl = document.getElementById("appShell");
    state.booting = true;
    // Don't flash local-mode data under what is probably a cloud session.
    // switchToCloud / switchToLocal both reload todos & projects when boot ends.
    state.todos = [];
    state.projects = [];
    if (appShellEl) {
      appShellEl.classList.add("app-booting");
      appShellEl.inert = true;
      appShellEl.setAttribute("aria-busy", "true");
    }
    render();
  },

  endBoot() {
    if (!state.booting) return;
    state.booting = false;
    const appShellEl = document.getElementById("appShell");
    if (appShellEl) {
      appShellEl.classList.remove("app-booting");
      appShellEl.inert = false;
      appShellEl.removeAttribute("aria-busy");
    }
    render();
  },

  async init() {
    this.setupListeners();
    this.paintBootHint();

    // Register LandingPage CTA handlers
    if (typeof LandingPage !== "undefined") {
      LandingPage.registerCTAHandlers({
        onGetStarted: () => this.openSignIn(),
        onSignIn: () => this.openSignIn(),
        onContinueLocal: () => {
          localStorage.setItem("momentum-workspace-intent", "local");
          this.showAppShell();
          this.setSignedOutState();
          WorkspaceRepository.switchToLocal();
        }
      });
    }

    try {
      // 1. Fetch Clerk Publishable Key safely from backend config endpoint
      const configRes = await fetch("/api/auth/config");
      if (!configRes.ok) {
        throw new Error(`Failed to load auth config: ${configRes.status}`);
      }
      const config = await configRes.json();
      this.publishableKey = config.publishableKey;

      if (!this.publishableKey) {
        console.warn("Clerk publishable key not configured; evaluating workspace intent.");
        const intent = localStorage.getItem("momentum-workspace-intent");
        if (intent === "local") {
          this.showAppShell();
          this.setSignedOutState();
          await WorkspaceRepository.switchToLocal();
        } else {
          this.setSignedOutState();
          this.showLanding();
        }
        return;
      }

      // 2. Load ClerkJS dynamic browser bundle into DOM
      await this.loadClerkScript();

      if (!window.Clerk) {
        throw new Error("Clerk SDK failed to initialize.");
      }

      // 3. Initialize Clerk instance
      this.clerk = window.Clerk;
      await this.clerk.load();

      this.isInitialized = true;

      // 4. Listen to auth state transitions (ignore duplicate heartbeats for already-synced active session)
      this.clerk.addListener(async (emission) => {
        const { user, session } = emission || {};
        if (user && session) {
          if (
            this.status === "signed_in" &&
            this._syncedSessionId === session.id &&
            this.currentUser &&
            WorkspaceRepository.isCloud() &&
            state.cloudStatus === "connected"
          ) {
            return;
          }
          this.showAppShell();
          await this.syncUserWithBackend(session, { isInteractiveSignIn: false });
        } else {
          const intent = localStorage.getItem("momentum-workspace-intent");
          if (intent === "cloud") {
            localStorage.removeItem("momentum-workspace-intent");
          }
          if (intent === "local") {
            this.showAppShell();
            this.setSignedOutState();
            await WorkspaceRepository.switchToLocal();
          } else {
            this.setSignedOutState();
            this.showLanding();
          }
        }
      });

      // 5. Initial auth evaluation
      if (this.clerk.user && this.clerk.session) {
        // Stay in the skeleton boot state until the cloud workspace starts loading.
        this.showAppShell({ booting: state.booting });
        await this.syncUserWithBackend(this.clerk.session, { isInteractiveSignIn: false });
      } else {
        const intent = localStorage.getItem("momentum-workspace-intent");
        if (intent === "cloud") {
          localStorage.removeItem("momentum-workspace-intent");
        }
        if (intent === "local") {
          this.showAppShell();
          this.setSignedOutState();
          await WorkspaceRepository.switchToLocal();
        } else {
          this.setSignedOutState();
          this.showLanding();
        }
      }
    } catch (err) {
      console.warn("Auth initialization fallback:", err);
      this.status = "signed_out";
      const intent = localStorage.getItem("momentum-workspace-intent");
      if (intent === "local") {
        this.showAppShell();
        this.setSignedOutState();
        await WorkspaceRepository.switchToLocal();
      } else {
        this.setSignedOutState();
        this.showLanding();
      }
    }
  },

  loadClerkScript() {
    return new Promise((resolve, reject) => {
      if (window.Clerk) return resolve();

      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/@clerk/clerk-js@5/dist/clerk.browser.js";
      script.async = true;
      script.crossOrigin = "anonymous";
      script.setAttribute("data-clerk-publishable-key", this.publishableKey);

      script.onload = () => resolve();
      script.onerror = (e) => reject(new Error("Failed to load ClerkJS script from CDN"));
      document.head.appendChild(script);
    });
  },

  showError(message) {
    const errorAlert = document.getElementById("authErrorAlert");
    const errorMessage = document.getElementById("authErrorMessage");
    if (errorAlert && errorMessage) {
      errorMessage.textContent = message || "An unexpected error occurred. Please try again.";
      errorAlert.style.display = "flex";
    }
  },

  clearError() {
    const errorAlert = document.getElementById("authErrorAlert");
    if (errorAlert) {
      errorAlert.style.display = "none";
    }
  },

  setLoading(btnId, isLoading) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.disabled = isLoading;
    const btnText = btn.querySelector(".btn-text");
    const spinner = btn.querySelector(".auth-btn-spinner");
    if (btnText) btnText.style.display = isLoading ? "none" : "inline";
    if (spinner) spinner.style.display = isLoading ? "inline-block" : "none";
  },

  setStep(step) {
    this.flowState.step = step;
    this.clearError();

    const step1 = document.getElementById("authStep1");
    const step2 = document.getElementById("authStep2");
    const targetEmailLabel = document.getElementById("authTargetEmailLabel");
    const codeInput = document.getElementById("authCodeInput");
    const emailInput = document.getElementById("authEmailInput");

    if (step === 1) {
      if (step1) step1.style.display = "block";
      if (step2) step2.style.display = "none";
      if (emailInput) {
        setTimeout(() => emailInput.focus(), 50);
      }
    } else if (step === 2) {
      if (step1) step1.style.display = "none";
      if (step2) step2.style.display = "block";
      if (targetEmailLabel) targetEmailLabel.textContent = this.flowState.email;
      if (codeInput) {
        codeInput.value = "";
        setTimeout(() => codeInput.focus(), 50);
      }
    }
  },

  /** Opens sign-in (resumes existing active Clerk session immediately if present). `reason` is an optional one-line benefit shown above the form. */
  async openSignIn({ reason = "" } = {}) {
    // If Clerk already holds an active browser session (e.g. previous sync hiccup), resume without forcing a new code!
    if (this.clerk) {
      const existingSession =
        this.clerk.session ||
        this.clerk.client?.sessions?.find((s) => s.status === "active");
      if (existingSession) {
        try {
          if (!this.clerk.session || this.clerk.session.id !== existingSession.id) {
            await this.clerk.setActive({ session: existingSession.id });
          }
          if (this.clerk.session) {
            this.showAppShell();
            await this.syncUserWithBackend(this.clerk.session, { isInteractiveSignIn: true });
            if (this.isAuthenticated()) return;
          }
        } catch (resumeErr) {
          console.warn("[Momentum Auth] Could not resume existing browser session:", resumeErr);
        }
      }
    }

    this.setStep(1);
    this.clearError();

    const reasonEl = document.getElementById("authReason");
    if (reasonEl) {
      reasonEl.textContent = typeof reason === "string" ? reason : "";
      reasonEl.hidden = !reasonEl.textContent;
    }

    if (userProfileWrap) userProfileWrap.classList.remove("open");
    if (userProfileBtn) userProfileBtn.setAttribute("aria-expanded", "false");

    const authModalOverlay = document.getElementById("authModalOverlay");
    if (authModalOverlay) {
      authModalOverlay.classList.add("active");
      authModalOverlay.setAttribute("aria-hidden", "false");
    }

    const emailInput = document.getElementById("authEmailInput");
    if (emailInput) {
      setTimeout(() => emailInput.focus(), 50);
    }
  },

  closeSignInModal() {
    const authModalOverlay = document.getElementById("authModalOverlay");
    if (authModalOverlay) {
      authModalOverlay.classList.remove("active");
      authModalOverlay.setAttribute("aria-hidden", "true");
    }
    this.clearError();
  },

  async handleEmailSubmit(e) {
    if (e) e.preventDefault();
    this.clearError();

    const emailInput = document.getElementById("authEmailInput");
    const email = (emailInput?.value || "").trim().toLowerCase();

    if (!email || !email.includes("@")) {
      this.showError("Please enter a valid email address.");
      return;
    }

    if (!this.clerk) {
      this.showError("Authentication service is initializing. Please try in a moment.");
      return;
    }

    this.setLoading("authContinueEmailBtn", true);

    try {
      // Check if an active Clerk session already matches this user before triggering another email code
      const existingSession =
        this.clerk.session ||
        this.clerk.client?.sessions?.find((s) => s.status === "active");
      if (existingSession) {
        const sessionEmail = existingSession.user?.primaryEmailAddress?.emailAddress?.toLowerCase();
        if (!sessionEmail || sessionEmail === email) {
          await this.clerk.setActive({ session: existingSession.id });
          if (this.clerk.session) {
            this.showAppShell();
            await this.syncUserWithBackend(this.clerk.session, { isInteractiveSignIn: true });
            if (this.isAuthenticated()) return;
          }
        }
      }

      this.flowState.email = email;
      const tempSecret = `M0m!_${crypto.randomUUID()}#9Z`;
      this.flowState.tempSecret = tempSecret;

      // 1. Try initiating Sign-In
      let shouldTrySignUp = false;
      try {
        const signIn = await this.clerk.client.signIn.create({
          identifier: email
        });

        // If Clerk immediately completed (e.g. trusted session), finish right away
        if (signIn.status === "complete" && signIn.createdSessionId) {
          await this.clerk.setActive({ session: signIn.createdSessionId });
          if (this.clerk.session) {
            this.showAppShell();
            await this.syncUserWithBackend(this.clerk.session, { isInteractiveSignIn: true });
          }
          return;
        }

        // Check for direct email_code factor in supportedFirstFactors
        const emailCodeFactor = signIn.supportedFirstFactors?.find(
          (f) => f.strategy === "email_code"
        );

        if (emailCodeFactor && emailCodeFactor.emailAddressId) {
          await signIn.prepareFirstFactor({
            strategy: "email_code",
            emailAddressId: emailCodeFactor.emailAddressId
          });

          this.flowState.mode = "sign_in_email_code";
          this.flowState.emailAddressId = emailCodeFactor.emailAddressId;
          this.setStep(2);
          return;
        }

        // Check for reset_password_email_code factor (for existing accounts with password)
        const resetCodeFactor = signIn.supportedFirstFactors?.find(
          (f) => f.strategy === "reset_password_email_code"
        );

        if (resetCodeFactor && resetCodeFactor.emailAddressId) {
          await signIn.prepareFirstFactor({
            strategy: "reset_password_email_code",
            emailAddressId: resetCodeFactor.emailAddressId
          });

          this.flowState.mode = "sign_in_reset_code";
          this.flowState.emailAddressId = resetCodeFactor.emailAddressId;
          this.setStep(2);
          return;
        }
      } catch (signInErr) {
        const firstErr = signInErr?.errors?.[0];
        const errCode = firstErr?.code || "";
        // If already signed in on Clerk client, resume session instead of failing
        if (errCode === "session_exists") {
          const fallbackSession = this.clerk.client?.sessions?.find((s) => s.status === "active") || this.clerk.session;
          if (fallbackSession) {
            await this.clerk.setActive({ session: fallbackSession.id });
            if (this.clerk.session) {
              this.showAppShell();
              await this.syncUserWithBackend(this.clerk.session, { isInteractiveSignIn: true });
              return;
            }
          }
        }
        // Only fall through to sign-up when Clerk reports the account doesn't exist
        const isNotFound =
          errCode === "form_identifier_not_found" ||
          errCode === "identifier_not_found" ||
          /couldn.?t find your account|not found|no account/i.test(firstErr?.message || signInErr?.message || "");
        if (!isNotFound) {
          throw signInErr;
        }
        shouldTrySignUp = true;
      }

      if (!shouldTrySignUp) {
        throw new Error("Could not find a supported sign-in method for that email.");
      }

      // 2. User is new -> Initiate Sign-Up
      let signUp = null;
      try {
        signUp = await this.clerk.client.signUp.create({
          emailAddress: email,
          password: tempSecret
        });
      } catch (signUpWithPwErr) {
        const pwCode = signUpWithPwErr?.errors?.[0]?.code || "";
        if (pwCode === "form_identifier_exists") {
          throw signUpWithPwErr;
        }
        signUp = await this.clerk.client.signUp.create({
          emailAddress: email
        });
      }

      await signUp.prepareEmailAddressVerification({
        strategy: "email_code"
      });

      this.flowState.mode = "sign_up";
      this.flowState.emailAddressId = null;
      this.setStep(2);
    } catch (err) {
      console.error("[Momentum Auth] Email authentication error:", err);
      const msg = err.errors?.[0]?.longMessage || err.errors?.[0]?.message || err.message || "Failed to send verification code.";
      this.showError(msg);
    } finally {
      this.setLoading("authContinueEmailBtn", false);
    }
  },

  async handleCodeSubmit(e) {
    if (e) e.preventDefault();
    if (this._verifyingCode) return;
    this.clearError();

    const codeInput = document.getElementById("authCodeInput");
    const code = (codeInput?.value || "").trim().replace(/\s+/g, "");

    if (!code || code.length < 6) {
      this.showError("Please enter the complete 6-digit verification code.");
      return;
    }

    if (!this.clerk) {
      this.showError("Authentication service is offline.");
      return;
    }

    this._verifyingCode = true;
    this.setLoading("authVerifyCodeBtn", true);

    try {
      let createdSessionId = null;

      if (this.flowState.mode === "sign_in_email_code") {
        const result = await this.clerk.client.signIn.attemptFirstFactor({
          strategy: "email_code",
          code: code
        });

        if (result.status === "complete") {
          createdSessionId = result.createdSessionId;
        } else {
          throw new Error(`Sign in status: ${result.status}`);
        }
      } else if (this.flowState.mode === "sign_in_reset_code") {
        const result = await this.clerk.client.signIn.attemptFirstFactor({
          strategy: "reset_password_email_code",
          code: code,
          password: this.flowState.tempSecret
        });

        if (result.status === "complete") {
          createdSessionId = result.createdSessionId;
        } else {
          throw new Error(`Sign in status: ${result.status}`);
        }
      } else if (this.flowState.mode === "sign_up") {
        let result = await this.clerk.client.signUp.attemptEmailAddressVerification({
          code: code
        });

        if (result.status === "complete") {
          createdSessionId = result.createdSessionId;
        } else if (result.status === "missing_requirements") {
          const missing = result.missingFields || [];
          const unverified = result.unverifiedFields || [];
          const allMissing = Array.from(new Set([...missing, ...unverified]));
          console.warn("[Momentum Auth] SignUp missing requirements:", allMissing);

          if (allMissing.includes("password")) {
            const updated = await this.clerk.client.signUp.update({
              password: this.flowState.tempSecret || `M0m!_${crypto.randomUUID()}#9Z`
            });

            if (updated.status === "complete") {
              createdSessionId = updated.createdSessionId;
            } else {
              throw new Error(`Sign up requirements remaining: ${updated.missingFields?.join(", ")}`);
            }
          } else {
            throw new Error(`Sign up requirements: ${allMissing.join(", ")}`);
          }
        } else {
          throw new Error(`Sign up status: ${result.status}`);
        }
      }

      if (createdSessionId) {
        await this.clerk.setActive({ session: createdSessionId });
        if (this.clerk.session) {
          this.showAppShell();
          await this.syncUserWithBackend(this.clerk.session, { isInteractiveSignIn: true });
        }
      } else {
        throw new Error("Verification could not complete session creation.");
      }
    } catch (err) {
      console.error("[Momentum Auth] Code verification error:", err);
      const msg = err.errors?.[0]?.longMessage || err.errors?.[0]?.message || err.message || "Incorrect verification code. Please check your email.";
      this.showError(msg);
    } finally {
      this._verifyingCode = false;
      this.setLoading("authVerifyCodeBtn", false);
    }
  },

  async handleResendCode() {
    this.clearError();
    if (!this.clerk || !this.flowState.email) return;

    try {
      if (this.flowState.mode === "sign_in_email_code" || this.flowState.mode === "sign_in_reset_code") {
        if (this.flowState.emailAddressId) {
          const strategy = this.flowState.mode === "sign_in_reset_code" ? "reset_password_email_code" : "email_code";
          await this.clerk.client.signIn.prepareFirstFactor({
            strategy: strategy,
            emailAddressId: this.flowState.emailAddressId
          });
        }
      } else if (this.flowState.mode === "sign_up") {
        await this.clerk.client.signUp.prepareEmailAddressVerification({
          strategy: "email_code"
        });
      }
      showToast("Verification code resent! Check your inbox.", 3000);
    } catch (err) {
      console.warn("Resend code error:", err);
      const msg = err.errors?.[0]?.longMessage || err.errors?.[0]?.message || "Could not resend code. Please try again shortly.";
      this.showError(msg);
    }
  },

  async handleGoogleAuth() {
    this.clearError();
    if (!this.clerk) {
      this.showError("Authentication service is connecting…");
      return;
    }

    try {
      const redirectUrl = window.location.origin + window.location.pathname;
      await this.clerk.authenticateWithRedirect({
        strategy: "oauth_google",
        redirectUrl: redirectUrl,
        redirectUrlComplete: redirectUrl
      });
    } catch (err) {
      console.warn("Google OAuth error:", err);
      const msg = err.errors?.[0]?.longMessage || err.errors?.[0]?.message || "Google sign-in could not be initiated.";
      this.showError(msg);
    }
  },

  async syncUserWithBackend(session, { isInteractiveSignIn = false } = {}) {
    if (!session) return;

    // Coalesce overlapping Clerk listener + manual sync calls into one in-flight operation
    if (this._syncPromise && this._syncingSessionId === session.id) {
      return this._syncPromise;
    }

    const wasSignedOut = this.status !== "signed_in" || !this.currentUser;
    this._syncingSessionId = session.id;

    this._syncPromise = (async () => {
      try {
        if (wasSignedOut) {
          this.status = "loading";
        }
        const token = await session.getToken();
        if (!token) {
          const tokErr = new Error("Could not retrieve session token");
          tokErr.status = 401;
          throw tokErr;
        }

        const res = await fetch("/api/auth/me", {
          headers: {
            Authorization: `Bearer ${token}`
          }
        });

        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          const apiErr = new Error(errorData.error?.message || `Server auth error: ${res.status}`);
          apiErr.status = res.status;
          throw apiErr;
        }

        const { user } = await res.json();
        this.currentUser = user;
        this._syncedUserId = user.id;
        this._syncedSessionId = session.id;
        this.closeSignInModal();
        this.endBoot();

        // Load Cloud Workspace before showing full signed-in badge & onboarding prompts
        await WorkspaceRepository.switchToCloud(user);

        // If switchToCloud detected an expired/unauthorized session, abort signed-in state cleanly
        if (!this.clerk?.session || (state.workspaceMode === "cloud" && state.cloudStatus === "error" && !this.currentUser)) {
          return;
        }

        this.status = "signed_in";
        try {
          localStorage.setItem("momentum-workspace-intent", "cloud");
        } catch (_) {}
        this.setSignedInState(user);

        const hasDisplayName = Boolean(user.displayName && user.displayName.trim());
        const onboardingDone = state.cloudSettings ? Boolean(state.cloudSettings.onboardingCompleted) : true;
        if (!hasDisplayName) {
          this.openDisplayNameModal(user);
        } else if (!onboardingDone && state.todos.length === 0 && state.projects.length === 0) {
          OnboardingManager.open();
        } else if (isInteractiveSignIn || wasSignedOut) {
          showToast(`Welcome back, ${user.displayName || "there"}!`, 3000);
        }

        render();
      } catch (err) {
        console.error("Backend identity verification failed:", err);
        const isAuthRejection = err?.status === 401 || /unauthoriz|authorized party|token|session/i.test(err?.message || "");
        if (isAuthRejection && this.clerk) {
          try {
            await this.clerk.signOut();
          } catch (_) {}
        }
        if (localStorage.getItem("momentum-workspace-intent") === "cloud") {
          localStorage.removeItem("momentum-workspace-intent");
        }
        this.setSignedOutState();
        const intent = localStorage.getItem("momentum-workspace-intent");
        if (intent === "local") {
          this.showAppShell();
          await WorkspaceRepository.switchToLocal();
        } else {
          this.showLanding();
        }
        showToast("We couldn't sign you in just now. Your tasks on this device are still here.", 4000);
      } finally {
        if (this._syncingSessionId === session.id) {
          this._syncPromise = null;
          this._syncingSessionId = null;
        }
      }
    })();

    return this._syncPromise;
  },

  async handleSessionExpired() {
    if (this._handlingExpiry) return;
    this._handlingExpiry = true;
    try {
      this._syncedSessionId = null;
      this._syncedUserId = null;
      if (this.clerk && this.clerk.session) {
        try {
          await this.clerk.signOut();
        } catch (_) {}
      }
      this.setSignedOutState();
      const intent = localStorage.getItem("momentum-workspace-intent");
      if (intent === "cloud") {
        localStorage.removeItem("momentum-workspace-intent");
      }
      if (intent === "local") {
        this.showAppShell();
        await WorkspaceRepository.switchToLocal();
      } else {
        this.showLanding();
      }
      render();
      showToast("Your session expired. Sign in again to keep syncing.", 4000);
    } finally {
      this._handlingExpiry = false;
    }
  },

  // --------------------------------------------------------------------------
  // Display Name Onboarding Modal
  // --------------------------------------------------------------------------
  openDisplayNameModal(user) {
    const overlay = document.getElementById("displayNameModalOverlay");
    const input = document.getElementById("dnModalInput");
    const error = document.getElementById("dnModalError");
    if (error) {
      error.textContent = "";
      error.style.display = "none";
    }
    if (input) {
      input.value = "";
    }
    if (overlay) {
      overlay.classList.add("active");
      overlay.setAttribute("aria-hidden", "false");
      setTimeout(() => input?.focus(), 50);
    }
  },

  closeDisplayNameModal() {
    const overlay = document.getElementById("displayNameModalOverlay");
    if (overlay) {
      overlay.classList.remove("active");
      overlay.setAttribute("aria-hidden", "true");
    }
  },

  async handleDisplayNameSubmit() {
    const input = document.getElementById("dnModalInput");
    const error = document.getElementById("dnModalError");
    const spinner = document.getElementById("dnModalSpinner");
    const btnText = document.querySelector("#dnModalSubmitBtn .dn-modal-btn-text");
    const btn = document.getElementById("dnModalSubmitBtn");

    const rawName = (input?.value || "").trim();
    if (!rawName) {
      if (error) {
        error.textContent = "Please enter a name.";
        error.style.display = "block";
      }
      return;
    }
    if (rawName.length > 50) {
      if (error) {
        error.textContent = "Display name cannot exceed 50 characters.";
        error.style.display = "block";
      }
      return;
    }

    if (btn) btn.disabled = true;
    if (btnText) btnText.style.display = "none";
    if (spinner) spinner.style.display = "inline-block";
    if (error) error.style.display = "none";

    try {
      const session = this.clerk?.session;
      const token = session ? await session.getToken() : null;
      if (!token) throw new Error("Not authenticated");

      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ displayName: rawName })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error?.message || "Failed to update display name.");
      }

      const { user: updatedUser } = await res.json();
      this.currentUser = updatedUser;
      this.setSignedInState(updatedUser);
      this.closeDisplayNameModal();
      render();

      const onboardingDone = state.cloudSettings ? Boolean(state.cloudSettings.onboardingCompleted) : true;
      if (!onboardingDone && state.todos.length === 0 && state.projects.length === 0) {
        OnboardingManager.open();
      } else {
        showToast(`Welcome to Momentum, ${updatedUser.displayName}!`, 3000);
      }
    } catch (err) {
      console.error("Display name update error:", err);
      if (error) {
        error.textContent = err.message || "Failed to save display name. Please try again.";
        error.style.display = "block";
      }
    } finally {
      if (btn) btn.disabled = false;
      if (btnText) btnText.style.display = "inline";
      if (spinner) spinner.style.display = "none";
    }
  },

  // --------------------------------------------------------------------------
  // Profile Editor Modal
  // --------------------------------------------------------------------------
  openProfileEditor() {
    if (!this.currentUser) return;
    const overlay = document.getElementById("profileEditorOverlay");
    const nameInput = document.getElementById("profileEditorNameInput");
    const emailInput = document.getElementById("profileEditorEmailDisplay");
    const error = document.getElementById("profileEditorError");

    if (error) {
      error.textContent = "";
      error.style.display = "none";
    }
    if (nameInput) {
      nameInput.value = this.currentUser.displayName || "";
    }
    if (emailInput) {
      emailInput.value = this.currentUser.email || "";
    }
    if (overlay) {
      overlay.classList.add("active");
      overlay.setAttribute("aria-hidden", "false");
      setTimeout(() => nameInput?.focus(), 50);
    }
  },

  closeProfileEditor() {
    const overlay = document.getElementById("profileEditorOverlay");
    if (overlay) {
      overlay.classList.remove("active");
      overlay.setAttribute("aria-hidden", "true");
    }
  },

  async handleProfileSave() {
    const nameInput = document.getElementById("profileEditorNameInput");
    const error = document.getElementById("profileEditorError");
    const spinner = document.getElementById("profileEditorSpinner");
    const btnText = document.querySelector("#profileEditorSaveBtn .profile-editor-btn-text");
    const btn = document.getElementById("profileEditorSaveBtn");

    const rawName = (nameInput?.value || "").trim();
    if (!rawName) {
      if (error) {
        error.textContent = "Display name cannot be empty.";
        error.style.display = "block";
      }
      return;
    }
    if (rawName.length > 50) {
      if (error) {
        error.textContent = "Display name cannot exceed 50 characters.";
        error.style.display = "block";
      }
      return;
    }

    if (btn) btn.disabled = true;
    if (btnText) btnText.style.display = "none";
    if (spinner) spinner.style.display = "inline-block";
    if (error) error.style.display = "none";

    try {
      const session = this.clerk?.session;
      const token = session ? await session.getToken() : null;
      if (!token) throw new Error("Not authenticated");

      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ displayName: rawName })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error?.message || "Failed to update profile.");
      }

      const { user: updatedUser } = await res.json();
      this.currentUser = updatedUser;
      this.setSignedInState(updatedUser);
      this.closeProfileEditor();
      render();
      showToast("Profile updated successfully.", 3000);
    } catch (err) {
      console.error("Profile save error:", err);
      if (error) {
        error.textContent = err.message || "Failed to save profile. Please try again.";
        error.style.display = "block";
      }
    } finally {
      if (btn) btn.disabled = false;
      if (btnText) btnText.style.display = "inline";
      if (spinner) spinner.style.display = "none";
    }
  },

  openAccountManagement() {
    if (!this.clerk || !this.currentUser) return;

    if (userProfileWrap) userProfileWrap.classList.remove("open");
    if (userProfileBtn) userProfileBtn.setAttribute("aria-expanded", "false");

    const isDark = document.documentElement.getAttribute("data-theme") !== "light";
    this.clerk.openUserProfile({
      appearance: {
        variables: {
          colorPrimary: isDark ? "#82B7EC" : "#265CB5",
          colorBackground: isDark ? "#18181B" : "#FFFFFF",
          colorText: isDark ? "#EDEDEF" : "#1C1B1F",
          colorInputBackground: isDark ? "#202024" : "#F0EEEA",
          colorInputText: isDark ? "#EDEDEF" : "#1C1B1F",
          borderRadius: "10px",
          fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif'
        }
      }
    });
  },

  async signOut() {
    if (userProfileWrap) userProfileWrap.classList.remove("open");
    if (userProfileBtn) userProfileBtn.setAttribute("aria-expanded", "false");

    if (this.clerk) {
      try {
        await this.clerk.signOut();
      } catch (err) {
        console.warn("Clerk sign-out error:", err);
      }
    }

    localStorage.removeItem("momentum-workspace-intent");
    this.currentUser = null;
    this.status = "signed_out";
    this.setSignedOutState();
    this.showLanding();
    showToast("Signed out.", 2500);
  },

  setSignedInState(user) {
    const avatarEl = document.querySelector("#userProfileBtn .user-avatar");
    const nameEl = document.querySelector("#userProfileBtn .user-name");
    const statusEl = document.querySelector("#userProfileBtn .user-status");

    // Identity hierarchy: verified display/full name → first name → "Momentum User"
    const displayName = (user.displayName && user.displayName.trim()) || user.firstName || "Momentum User";
    const avatarInitial = displayName !== "Momentum User" ? (displayName[0] || "M").toUpperCase() : "M";

    if (avatarEl) {
      if (user.avatarUrl) {
        const img = document.createElement("img");
        img.src = user.avatarUrl;
        img.className = "user-avatar-img";
        img.alt = "Profile photo";
        avatarEl.textContent = "";
        avatarEl.appendChild(img);
      } else {
        avatarEl.textContent = avatarInitial;
      }
    }

    if (nameEl) {
      nameEl.textContent = displayName;
    }

    if (statusEl) {
      statusEl.className = "user-status cloud-connected";
      statusEl.innerHTML = `<span class="user-status-dot"></span>Saved to your account`;
    }

    if (accountMenuHeaderTitle) accountMenuHeaderTitle.textContent = displayName;
    if (accountMenuHeaderSub) accountMenuHeaderSub.textContent = user.email || "Your account";

    if (menuSignInBtn) menuSignInBtn.style.display = "none";
    if (menuEditProfileBtn) menuEditProfileBtn.style.display = "flex";
    if (menuManageAccountBtn) menuManageAccountBtn.style.display = "flex";
    if (menuSignOutBtn) menuSignOutBtn.style.display = "flex";

    if (accountMenuBadge) {
      accountMenuBadge.textContent = "Signed in";
      accountMenuBadge.classList.add("cloud-badge");
    }
  },

  setSignedOutState() {
    this.currentUser = null;
    this.status = "signed_out";
    this._syncedSessionId = null;
    this._syncedUserId = null;

    const avatarEl = document.querySelector("#userProfileBtn .user-avatar");
    const nameEl = document.querySelector("#userProfileBtn .user-name");
    const statusEl = document.querySelector("#userProfileBtn .user-status");

    if (avatarEl) {
      avatarEl.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"></circle><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"></path></svg>`;
    }

    if (nameEl) {
      nameEl.textContent = "Not signed in";
    }

    if (statusEl) {
      statusEl.className = "user-status";
      statusEl.textContent = "On this device only";
    }

    if (accountMenuHeaderTitle) accountMenuHeaderTitle.textContent = "Not signed in";
    if (accountMenuHeaderSub) accountMenuHeaderSub.textContent = "Your tasks are saved on this device only";

    if (menuSignInBtn) menuSignInBtn.style.display = "flex";
    if (menuEditProfileBtn) menuEditProfileBtn.style.display = "none";
    if (menuManageAccountBtn) menuManageAccountBtn.style.display = "none";
    if (menuSignOutBtn) menuSignOutBtn.style.display = "none";

    if (accountMenuBadge) {
      accountMenuBadge.textContent = "No account";
      accountMenuBadge.classList.remove("cloud-badge");
    }
  },

  setupListeners() {
    const closeAuthModalBtn = document.getElementById("closeAuthModalBtn");
    const authModalOverlay = document.getElementById("authModalOverlay");
    const emailForm = document.getElementById("authEmailForm");
    const codeForm = document.getElementById("authCodeForm");
    const googleBtn = document.getElementById("authGoogleBtn");
    const continueLocalBtn = document.getElementById("authContinueLocalBtn");
    const resendCodeBtn = document.getElementById("authResendCodeBtn");
    const changeEmailBtn = document.getElementById("authChangeEmailBtn");
    const codeInput = document.getElementById("authCodeInput");

    // Display Name Onboarding Modal elements
    const dnModalSubmitBtn = document.getElementById("dnModalSubmitBtn");
    const dnModalInput = document.getElementById("dnModalInput");
    const displayNameModalOverlay = document.getElementById("displayNameModalOverlay");

    // Profile Editor Modal elements
    const profileEditorCloseBtn = document.getElementById("profileEditorCloseBtn");
    const profileEditorCancelBtn = document.getElementById("profileEditorCancelBtn");
    const profileEditorSaveBtn = document.getElementById("profileEditorSaveBtn");
    const profileEditorOverlay = document.getElementById("profileEditorOverlay");
    const profileEditorNameInput = document.getElementById("profileEditorNameInput");

    if (closeAuthModalBtn) {
      closeAuthModalBtn.addEventListener("click", () => this.closeSignInModal());
    }

    if (authModalOverlay) {
      authModalOverlay.addEventListener("click", (e) => {
        if (e.target === authModalOverlay) {
          this.closeSignInModal();
        }
      });
    }

    if (emailForm) {
      emailForm.addEventListener("submit", (e) => this.handleEmailSubmit(e));
    }

    if (codeForm) {
      codeForm.addEventListener("submit", (e) => this.handleCodeSubmit(e));
    }

    if (codeInput) {
      codeInput.addEventListener("input", (e) => {
        const val = e.target.value.replace(/\D/g, "");
        e.target.value = val;
        if (val.length === 6 && !this._verifyingCode) {
          this.handleCodeSubmit();
        }
      });
    }

    if (googleBtn) {
      googleBtn.addEventListener("click", () => this.handleGoogleAuth());
    }

    if (continueLocalBtn) {
      continueLocalBtn.addEventListener("click", () => {
        this.closeSignInModal();
        localStorage.setItem("momentum-workspace-intent", "local");
        this.showAppShell();
        this.setSignedOutState();
        WorkspaceRepository.switchToLocal();
      });
    }

    if (resendCodeBtn) {
      resendCodeBtn.addEventListener("click", () => this.handleResendCode());
    }

    if (changeEmailBtn) {
      changeEmailBtn.addEventListener("click", () => this.setStep(1));
    }

    // Display Name Onboarding Modal listeners
    if (dnModalSubmitBtn) {
      dnModalSubmitBtn.addEventListener("click", () => this.handleDisplayNameSubmit());
    }

    if (dnModalInput) {
      dnModalInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          this.handleDisplayNameSubmit();
        }
      });
    }

    // Profile Editor Modal listeners
    if (profileEditorCloseBtn) {
      profileEditorCloseBtn.addEventListener("click", () => this.closeProfileEditor());
    }

    if (profileEditorCancelBtn) {
      profileEditorCancelBtn.addEventListener("click", () => this.closeProfileEditor());
    }

    if (profileEditorSaveBtn) {
      profileEditorSaveBtn.addEventListener("click", () => this.handleProfileSave());
    }

    if (profileEditorNameInput) {
      profileEditorNameInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          this.handleProfileSave();
        }
      });
    }

    if (profileEditorOverlay) {
      profileEditorOverlay.addEventListener("click", (e) => {
        if (e.target === profileEditorOverlay) {
          this.closeProfileEditor();
        }
      });
    }
  }
};

// ==========================================================================
// 17C. STAGE 5: ONBOARDING MANAGER (3-STEP WORKFLOW)
// ==========================================================================
const OnboardingManager = {
  currentStep: 1,

  open() {
    const overlay = document.getElementById("onboardingModalOverlay");
    if (!overlay) return;
    this.setStep(1);
    overlay.classList.add("active");
    overlay.setAttribute("aria-hidden", "false");
  },

  close() {
    const overlay = document.getElementById("onboardingModalOverlay");
    if (overlay) {
      overlay.classList.remove("active");
      overlay.setAttribute("aria-hidden", "true");
    }
  },

  setStep(stepNum) {
    this.currentStep = stepNum;
    for (let i = 1; i <= 3; i++) {
      const stepEl = document.getElementById(`onboardingStep${i}`);
      const indEl = document.getElementById(`onboardingStepIndicator${i}`);
      if (stepEl) stepEl.style.display = i === stepNum ? "block" : "none";
      if (indEl) {
        if (i <= stepNum) {
          indEl.classList.add("active");
        } else {
          indEl.classList.remove("active");
        }
      }
    }
    if (stepNum === 3) {
      setTimeout(() => document.getElementById("onboardingFirstTaskInput")?.focus(), 50);
    }
  },

  async skip() {
    try {
      if (WorkspaceRepository.isCloud()) {
        CloudDataStore.queueSettingsSave({ onboardingCompleted: true });
        if (state.cloudSettings) {
          state.cloudSettings.onboardingCompleted = true;
        }
      }
    } catch (err) {
      console.warn("Skip onboarding error:", err);
    }
    this.close();
  },

  async finish() {
    const spinner = document.getElementById("onboardingSpinner");
    const finishBtn = document.getElementById("onboardingStep3FinishBtn");
    const btnText = finishBtn?.querySelector(".btn-text");
    if (finishBtn) finishBtn.disabled = true;
    if (btnText) btnText.style.display = "none";
    if (spinner) spinner.style.display = "inline-block";

    try {
      // Create starter projects if selected
      const workSelected = document.getElementById("onboardProjWork")?.checked;
      const personalSelected = document.getElementById("onboardProjPersonal")?.checked;
      const sideProjSelected = document.getElementById("onboardProjSideProjects")?.checked;

      let createdWorkProj = null;

      if (workSelected) {
        createdWorkProj = await WorkspaceRepository.createProject({
          name: "Work & Professional",
          color: "#2563EB"
        });
      }
      if (personalSelected) {
        await WorkspaceRepository.createProject({
          name: "Personal Life",
          color: "#488563"
        });
      }
      if (sideProjSelected) {
        await WorkspaceRepository.createProject({
          name: "Creative & Ideas",
          color: "#009BB8"
        });
      }

      // Create first task if typed
      const firstTaskTitle = (document.getElementById("onboardingFirstTaskInput")?.value || "").trim();
      if (firstTaskTitle) {
        const todayStr = getLocalDateString();
        await WorkspaceRepository.createTask({
          title: firstTaskTitle,
          description: "",
          priority: "high",
          dueDate: todayStr,
          dueTime: null,
          projectId: createdWorkProj ? createdWorkProj.id : null,
          tags: ["focus"],
          notes: "",
          reminder: null,
          recurrence: "none",
          subtasks: []
        });
      }

      // Persist onboardingCompleted
      if (WorkspaceRepository.isCloud()) {
        CloudDataStore.queueSettingsSave({ onboardingCompleted: true });
        if (state.cloudSettings) {
          state.cloudSettings.onboardingCompleted = true;
        }
      }

      this.close();
      render();
      showToast("You're all set. Welcome to Momentum!", 3500);
    } catch (err) {
      console.error("Finish onboarding error:", err);
      showToast("Something didn't finish setting up, but you can start adding tasks.", 3500);
      this.close();
    } finally {
      if (finishBtn) finishBtn.disabled = false;
      if (btnText) btnText.style.display = "inline";
      if (spinner) spinner.style.display = "none";
    }
  },

  setupListeners() {
    document.getElementById("onboardingStep1NextBtn")?.addEventListener("click", () => this.setStep(2));
    document.getElementById("onboardingStep1SkipBtn")?.addEventListener("click", () => this.skip());
    document.getElementById("onboardingStep2BackBtn")?.addEventListener("click", () => this.setStep(1));
    document.getElementById("onboardingStep2NextBtn")?.addEventListener("click", () => this.setStep(3));
    document.getElementById("onboardingStep3SkipBtn")?.addEventListener("click", () => this.skip());
    document.getElementById("onboardingStep3FinishBtn")?.addEventListener("click", () => this.finish());
    document.getElementById("onboardingFirstTaskInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.finish();
      }
    });
  }
};

// ==========================================================================
// 17D. STAGE 5: ACCOUNT & DATA MANAGEMENT & FAILURE-SAFE DELETION
// ==========================================================================
const AccountDataManager = {
  open() {
    const overlay = document.getElementById("accountDataModalOverlay");
    const statusText = document.getElementById("accountDataStatusText");
    const dangerZone = document.getElementById("accountDataDangerZone");
    if (!overlay) return;

    if (userProfileWrap) userProfileWrap.classList.remove("open");
    if (userProfileBtn) userProfileBtn.setAttribute("aria-expanded", "false");

    const isCloud = WorkspaceRepository.isCloud() && AuthManager.currentUser;
    if (statusText) {
      statusText.textContent = isCloud
        ? `Signed in as ${AuthManager.currentUser.displayName || "you"}${AuthManager.currentUser.email ? ` (${AuthManager.currentUser.email})` : ""}. Your tasks are saved to your account.`
        : "You’re not signed in. Your tasks are saved on this device only.";
    }

    if (dangerZone) {
      dangerZone.style.display = isCloud ? "block" : "none";
    }

    overlay.classList.add("active");
    overlay.setAttribute("aria-hidden", "false");
  },

  close() {
    const overlay = document.getElementById("accountDataModalOverlay");
    if (overlay) {
      overlay.classList.remove("active");
      overlay.setAttribute("aria-hidden", "true");
    }
  },

  exportCloud() {
    if (!WorkspaceRepository.isCloud() || !AuthManager.currentUser) {
      showToast("Sign in to download your account's tasks.", 3000);
      return;
    }
    const backup = {
      app: "Momentum",
      scope: "cloud",
      user: AuthManager.currentUser.email || AuthManager.currentUser.id,
      exportedAt: new Date().toISOString(),
      todos: state.todos,
      projects: state.projects
    };
    this.downloadJson(backup, `momentum-cloud-backup-${getLocalDateString()}.json`);
    showToast("Backup downloaded", 2500, null, "check");
  },

  exportLocal() {
    const localTodos = LocalDataStore.getTodos();
    const localProjects = LocalDataStore.getProjects();
    const backup = {
      app: "Momentum",
      scope: "local",
      exportedAt: new Date().toISOString(),
      todos: localTodos,
      projects: localProjects
    };
    this.downloadJson(backup, `momentum-local-backup-${getLocalDateString()}.json`);
    showToast("Backup downloaded", 2500, null, "check");
  },

  downloadJson(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  openDeleteModal() {
    this.close();
    const overlay = document.getElementById("deleteAccountModalOverlay");
    const input = document.getElementById("deleteConfirmInput");
    const btn = document.getElementById("confirmDeleteAccountBtn");
    const err = document.getElementById("deleteAccountError");
    if (input) input.value = "";
    if (btn) btn.disabled = true;
    if (err) {
      err.textContent = "";
      err.style.display = "none";
    }
    if (overlay) {
      overlay.classList.add("active");
      overlay.setAttribute("aria-hidden", "false");
      setTimeout(() => input?.focus(), 50);
    }
  },

  closeDeleteModal() {
    const overlay = document.getElementById("deleteAccountModalOverlay");
    if (overlay) {
      overlay.classList.remove("active");
      overlay.setAttribute("aria-hidden", "true");
    }
  },

  async handleDeleteAccount() {
    const input = document.getElementById("deleteConfirmInput");
    const btn = document.getElementById("confirmDeleteAccountBtn");
    const btnText = btn?.querySelector(".btn-text");
    const spinner = btn?.querySelector(".delete-spinner");
    const errEl = document.getElementById("deleteAccountError");

    if ((input?.value || "").trim() !== "DELETE") {
      return;
    }

    if (btn) btn.disabled = true;
    if (btnText) btnText.style.display = "none";
    if (spinner) spinner.style.display = "inline-block";
    if (errEl) errEl.style.display = "none";

    try {
      const session = AuthManager.clerk?.session;
      const token = session ? await session.getToken() : null;
      if (!token) throw new Error("Authentication token unavailable.");

      const res = await fetch("/api/auth/me", {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error?.message || `Account deletion failed with status ${res.status}`);
      }

      const resJson = await res.json().catch(() => ({}));

      if (resJson.status === "PARTIAL_DELETION") {
        // Cloud data in Neon was deleted; Clerk identity deletion did not complete
        this.closeDeleteModal();
        await AuthManager.signOut();
        showToast("Your tasks were deleted, but we couldn't finish closing your sign-in. Please contact us to complete it.", 6000);
        return;
      }

      // Full deletion completed (both Neon database and Clerk identity wiped)
      // Note: Local storage (Local Workspace) is strictly preserved!
      this.closeDeleteModal();
      await AuthManager.signOut();
      showToast("Your account has been permanently deleted.", 4500);
    } catch (err) {
      console.error("Account deletion failed:", err);
      if (errEl) {
        errEl.textContent = err.message || "Failed to delete account. Please try again.";
        errEl.style.display = "block";
      }
      if (btn) btn.disabled = false;
      if (btnText) btnText.style.display = "inline";
      if (spinner) spinner.style.display = "none";
    }
  },

  setupListeners() {
    document.getElementById("closeAccountDataModalBtn")?.addEventListener("click", () => this.close());
    document.getElementById("accountDataModalOverlay")?.addEventListener("click", (e) => {
      if (e.target.id === "accountDataModalOverlay") this.close();
    });
    document.getElementById("exportCloudDataBtn")?.addEventListener("click", () => this.exportCloud());
    document.getElementById("exportLocalDataBtn")?.addEventListener("click", () => this.exportLocal());
    document.getElementById("openDeleteAccountModalBtn")?.addEventListener("click", () => this.openDeleteModal());
    document.getElementById("closeDeleteAccountModalBtn")?.addEventListener("click", () => this.closeDeleteModal());
    document.getElementById("cancelDeleteAccountBtn")?.addEventListener("click", () => this.closeDeleteModal());
    document.getElementById("deleteAccountModalOverlay")?.addEventListener("click", (e) => {
      if (e.target.id === "deleteAccountModalOverlay") this.closeDeleteModal();
    });
    
    const confirmInput = document.getElementById("deleteConfirmInput");
    const confirmBtn = document.getElementById("confirmDeleteAccountBtn");
    if (confirmInput && confirmBtn) {
      confirmInput.addEventListener("input", (e) => {
        confirmBtn.disabled = e.target.value.trim() !== "DELETE";
      });
    }

    confirmBtn?.addEventListener("click", () => this.handleDeleteAccount());
  }
};

// ==========================================================================
// 17E. STAGE 5: PRIVACY & DATA TRANSPARENCY MODAL
// ==========================================================================
const PrivacyManager = {
  open() {
    const overlay = document.getElementById("privacyModalOverlay");
    if (userProfileWrap) userProfileWrap.classList.remove("open");
    if (userProfileBtn) userProfileBtn.setAttribute("aria-expanded", "false");
    if (overlay) {
      overlay.classList.add("active");
      overlay.setAttribute("aria-hidden", "false");
    }
  },

  close() {
    const overlay = document.getElementById("privacyModalOverlay");
    if (overlay) {
      overlay.classList.remove("active");
      overlay.setAttribute("aria-hidden", "true");
    }
  },

  setupListeners() {
    document.getElementById("landingPrivacyBtn")?.addEventListener("click", () => this.open());
    document.getElementById("menuPrivacyBtn")?.addEventListener("click", () => this.open());
    document.getElementById("closePrivacyModalBtn")?.addEventListener("click", () => this.close());
    document.getElementById("closePrivacyModalBottomBtn")?.addEventListener("click", () => this.close());
    const overlay = document.getElementById("privacyModalOverlay");
    if (overlay) {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) this.close();
      });
    }
  }
};

// ==========================================================================
// 17F. STAGE 5: FEEDBACK MODAL
// ==========================================================================
const FeedbackManager = {
  open() {
    const overlay = document.getElementById("feedbackModalOverlay");
    if (userProfileWrap) userProfileWrap.classList.remove("open");
    if (userProfileBtn) userProfileBtn.setAttribute("aria-expanded", "false");
    if (overlay) {
      overlay.classList.add("active");
      overlay.setAttribute("aria-hidden", "false");
    }
  },

  close() {
    const overlay = document.getElementById("feedbackModalOverlay");
    if (overlay) {
      overlay.classList.remove("active");
      overlay.setAttribute("aria-hidden", "true");
    }
  },

  setupListeners() {
    document.getElementById("landingFeedbackBtn")?.addEventListener("click", () => this.open());
    document.getElementById("menuFeedbackBtn")?.addEventListener("click", () => this.open());
    document.getElementById("closeFeedbackModalBtn")?.addEventListener("click", () => this.close());
    document.getElementById("closeFeedbackNoticeBtn")?.addEventListener("click", () => this.close());
    const overlay = document.getElementById("feedbackModalOverlay");
    if (overlay) {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) this.close();
      });
    }
  }
};

// ==========================================================================
// 17B. STAGE 4E: IMPORT WORKSPACE MANAGER
// ==========================================================================
const ImportManager = {
  isImporting: false,

  checkAndPromptImport() {
    const banner = document.getElementById("importWorkspaceBanner");
    const menuBtn = document.getElementById("menuImportWorkspaceBtn");

    // Only available when connected in Cloud mode
    if (!WorkspaceRepository.isCloud() || state.cloudStatus !== "connected") {
      if (banner) banner.style.display = "none";
      if (menuBtn) menuBtn.style.display = "none";
      return;
    }

    const localTodos = LocalDataStore.getTodos();
    const localProjects = LocalDataStore.getProjects();
    const totalLocalItems = localTodos.length + localProjects.length;

    // No local data -> hide banner & menu button
    if (totalLocalItems === 0) {
      if (banner) banner.style.display = "none";
      if (menuBtn) menuBtn.style.display = "none";
      return;
    }

    // Has local data -> show menu button for explicit invocation
    if (menuBtn) menuBtn.style.display = "flex";

    // Check banner suppression (session dismissal or previously recorded import)
    const userId = AuthManager.currentUser?.id;
    const isSessionDismissed = userId && sessionStorage.getItem(`momentum_import_dismissed_${userId}`) === "true";

    let isAlreadyImported = false;
    try {
      const history = JSON.parse(localStorage.getItem("momentum_import_history_v1") || "{}");
      if (userId && history[userId]) {
        isAlreadyImported = true;
      }
    } catch {
      isAlreadyImported = false;
    }

    if (!isSessionDismissed && !isAlreadyImported) {
      if (banner) {
        banner.style.display = "flex";
        const taskCountEl = document.getElementById("importBannerTaskCount");
        const projCountEl = document.getElementById("importBannerProjectCount");
        if (taskCountEl) taskCountEl.textContent = localTodos.length;
        if (projCountEl) projCountEl.textContent = localProjects.length;
      }
    } else {
      if (banner) banner.style.display = "none";
    }
  },

  dismissBanner() {
    const banner = document.getElementById("importWorkspaceBanner");
    if (banner) banner.style.display = "none";
    const userId = AuthManager.currentUser?.id;
    if (userId) {
      sessionStorage.setItem(`momentum_import_dismissed_${userId}`, "true");
    }
  },

  openImportModal() {
    if (userProfileWrap) userProfileWrap.classList.remove("open");
    if (userProfileBtn) userProfileBtn.setAttribute("aria-expanded", "false");

    const localTodos = LocalDataStore.getTodos();
    const localProjects = LocalDataStore.getProjects();
    const localSubtasks = localTodos.reduce((sum, t) => sum + (Array.isArray(t.subtasks) ? t.subtasks.length : 0), 0);

    const taskCountEl = document.getElementById("importModalTaskCount");
    const projCountEl = document.getElementById("importModalProjectCount");
    const subtaskCountEl = document.getElementById("importModalSubtaskCount");
    const errorEl = document.getElementById("importModalError");
    const confirmBtn = document.getElementById("importModalConfirmBtn");
    const spinner = confirmBtn?.querySelector(".import-btn-spinner");

    if (taskCountEl) taskCountEl.textContent = localTodos.length;
    if (projCountEl) projCountEl.textContent = localProjects.length;
    if (subtaskCountEl) subtaskCountEl.textContent = localSubtasks;

    if (errorEl) {
      errorEl.style.display = "none";
      errorEl.textContent = "";
    }

    if (confirmBtn) {
      confirmBtn.disabled = false;
      const btnText = confirmBtn.querySelector(".btn-text");
      if (btnText) btnText.textContent = "Copy into my account";
    }
    if (spinner) spinner.style.display = "none";

    const modalOverlay = document.getElementById("importModalOverlay");
    if (modalOverlay) {
      modalOverlay.classList.add("active");
      modalOverlay.setAttribute("aria-hidden", "false");
    }
  },

  closeImportModal() {
    const modalOverlay = document.getElementById("importModalOverlay");
    if (modalOverlay) {
      modalOverlay.classList.remove("active");
      modalOverlay.setAttribute("aria-hidden", "true");
    }
  },

  async handleImport() {
    if (this.isImporting) return;

    const confirmBtn = document.getElementById("importModalConfirmBtn");
    const spinner = confirmBtn?.querySelector(".import-btn-spinner");
    const errorEl = document.getElementById("importModalError");

    if (errorEl) {
      errorEl.style.display = "none";
      errorEl.textContent = "";
    }

    this.isImporting = true;
    if (confirmBtn) confirmBtn.disabled = true;
    if (spinner) spinner.style.display = "inline-block";

    try {
      const localProjects = LocalDataStore.getProjects();
      const localTodos = LocalDataStore.getTodos();
      const localTheme = LocalDataStore.getTheme();
      const localSort = LocalDataStore.getSortPreference();

      // Build payload matching server schema
      const snapshot = {
        projects: localProjects.map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          createdAt: p.createdAt || new Date().toISOString()
        })),
        tasks: localTodos.map((t) => ({
          id: t.id,
          title: t.title,
          description: t.description || "",
          priority: t.priority || "medium",
          dueDate: t.dueDate || null,
          dueTime: t.dueTime || null,
          projectId: t.projectId || null,
          tags: t.tags || [],
          completed: !!t.completed,
          createdAt: t.createdAt || new Date().toISOString(),
          completedAt: t.completedAt || null,
          subtasks: (t.subtasks || []).map((s) => ({
            id: s.id,
            title: s.title,
            completed: !!s.completed,
            createdAt: s.createdAt || new Date().toISOString()
          })),
          notes: t.notes || "",
          reminder: t.reminder || null,
          recurrence: t.recurrence || "none",
          recurrenceSeriesId: t.recurrenceSeriesId || null,
          generatedNextOccurrenceId: t.generatedNextOccurrenceId || null
        })),
        settings: {
          theme: localTheme,
          sortPreference: localSort
        }
      };

      const importId = crypto.randomUUID();
      const result = await CloudDataStore.importWorkspace(importId, snapshot);

      // Record non-sensitive minimal import metadata in local UX history
      const userId = AuthManager.currentUser?.id;
      if (userId) {
        try {
          const history = JSON.parse(localStorage.getItem("momentum_import_history_v1") || "{}");
          history[userId] = {
            importId,
            importedAt: new Date().toISOString(),
            taskCount: result.taskCount || 0,
            projectCount: result.projectCount || 0
          };
          localStorage.setItem("momentum_import_history_v1", JSON.stringify(history));
        } catch (storageErr) {
          console.warn("[ImportManager] Failed to write import history:", storageErr);
        }
      }

      this.closeImportModal();

      const banner = document.getElementById("importWorkspaceBanner");
      if (banner) banner.style.display = "none";

      const addedTasks = result.taskCount || 0;
      const addedProjects = result.projectCount || 0;
      showToast(`Import complete! Added ${addedTasks} task${addedTasks === 1 ? "" : "s"} and ${addedProjects} project${addedProjects === 1 ? "" : "s"}.`, 4000);

      // Authoritative Cloud Refresh
      await WorkspaceRepository.switchToCloud(AuthManager.currentUser);
    } catch (err) {
      console.error("[ImportManager] Workspace import failed:", err);
      if (errorEl) {
        errorEl.textContent = err.message || "An error occurred while importing the workspace. Please try again.";
        errorEl.style.display = "block";
      }
      if (confirmBtn) confirmBtn.disabled = false;
      if (spinner) spinner.style.display = "none";
    } finally {
      this.isImporting = false;
    }
  },

  setupListeners() {
    const bannerDismissBtn = document.getElementById("importBannerDismissBtn");
    const bannerActionBtn = document.getElementById("importBannerActionBtn");
    const menuImportBtn = document.getElementById("menuImportWorkspaceBtn");
    const closeImportModalBtn = document.getElementById("closeImportModalBtn");
    const cancelImportModalBtn = document.getElementById("importModalCancelBtn");
    const confirmImportModalBtn = document.getElementById("importModalConfirmBtn");
    const importModalOverlay = document.getElementById("importModalOverlay");

    if (bannerDismissBtn) {
      bannerDismissBtn.addEventListener("click", () => this.dismissBanner());
    }

    if (bannerActionBtn) {
      bannerActionBtn.addEventListener("click", () => this.openImportModal());
    }

    if (menuImportBtn) {
      menuImportBtn.addEventListener("click", () => this.openImportModal());
    }

    if (closeImportModalBtn) {
      closeImportModalBtn.addEventListener("click", () => this.closeImportModal());
    }

    if (cancelImportModalBtn) {
      cancelImportModalBtn.addEventListener("click", () => {
        this.closeImportModal();
        this.dismissBanner();
      });
    }

    if (confirmImportModalBtn) {
      confirmImportModalBtn.addEventListener("click", () => this.handleImport());
    }

    if (importModalOverlay) {
      importModalOverlay.addEventListener("click", (e) => {
        if (e.target === importModalOverlay && !this.isImporting) {
          this.closeImportModal();
        }
      });
    }
  }
};
