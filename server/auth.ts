import { createClerkClient } from "@clerk/backend";
import type { VercelRequest } from "@vercel/node";
import * as dotenv from "dotenv";
import { getDbPool, schema } from "./db.js";
import { eq } from "drizzle-orm";
import { ApiError } from "./errors.js";

dotenv.config({ override: true });

const secretKey = process.env.CLERK_SECRET_KEY;
const publishableKey = process.env.VITE_CLERK_PUBLISHABLE_KEY || process.env.CLERK_PUBLISHABLE_KEY;

if (!secretKey) {
  console.warn("WARNING: CLERK_SECRET_KEY is not set in environment variables.");
}

export const clerkClient = createClerkClient({
  secretKey: secretKey || "",
  publishableKey: publishableKey || ""
});

const isProduction = process.env.NODE_ENV === "production";

// Configured authorized parties: environment-driven in production + Vercel deployment hosts, localhost in development
const devAuthorizedParties = [
  "http://localhost:8088",
  "http://127.0.0.1:8088",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
];

export function normalizeOrigin(rawValue: string | undefined | null): string | null {
  if (!rawValue || typeof rawValue !== "string") return null;
  const trimmed = rawValue.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function getHeaderHost(req?: VercelRequest | Request): string | null {
  if (!req) return null;
  let rawHost: string | undefined;
  if (req instanceof Request) {
    rawHost = req.headers.get("x-forwarded-host") || req.headers.get("host") || undefined;
    if (!rawHost && req.url) {
      try {
        rawHost = new URL(req.url).host;
      } catch (_) {}
    }
  } else {
    const xfHost = req.headers["x-forwarded-host"];
    const hHost = req.headers.host;
    rawHost = Array.isArray(xfHost) ? xfHost[0] : (xfHost || (Array.isArray(hHost) ? hHost[0] : hHost));
  }
  if (!rawHost) return null;
  const first = rawHost.split(",")[0].trim().toLowerCase();
  return /^[a-z0-9.-]+(?::\d+)?$/.test(first) ? first : null;
}

function extractVercelProjectAndTeam(sub: string): { projectPrefix: string; teamSuffix: string } {
  const parts = sub.split("-").filter(Boolean);
  const projectPrefix = parts.length >= 2 ? `${parts[0]}-${parts[1]}` : (parts[0] || "");
  const projIdx = sub.lastIndexOf("-projects");
  let teamSuffix = "";
  if (projIdx > 0) {
    // Capture "-<team>-projects" or at least last two segments ending in "-projects"
    const before = sub.slice(0, projIdx);
    const dashBefore = before.lastIndexOf("-");
    teamSuffix = dashBefore > 0 ? sub.slice(dashBefore) : sub.slice(projIdx);
  }
  return { projectPrefix, teamSuffix };
}

function isSameVercelPreviewScope(requestHost: string, knownVercelHosts: string[]): boolean {
  if (!requestHost.endsWith(".vercel.app")) return false;
  const reqSub = requestHost.slice(0, -".vercel.app".length);
  const reqScope = extractVercelProjectAndTeam(reqSub);

  for (const known of knownVercelHosts) {
    const clean = known.replace(/^https?:\/\//i, "").split(":")[0].toLowerCase();
    if (!clean.endsWith(".vercel.app")) continue;
    if (requestHost === clean) return true;
    const knownSub = clean.slice(0, -".vercel.app".length);
    const knownScope = extractVercelProjectAndTeam(knownSub);

    // Require BOTH matching multi-part project prefix AND team scope when team suffix is present,
    // or matching full project prefix against production/vercel deployment subdomain.
    const prefixMatches =
      Boolean(knownScope.projectPrefix) &&
      reqScope.projectPrefix === knownScope.projectPrefix &&
      (reqSub === knownSub || reqSub.startsWith(`${knownScope.projectPrefix}-`));
    const teamMatches =
      !knownScope.teamSuffix ||
      !reqScope.teamSuffix ||
      reqScope.teamSuffix === knownScope.teamSuffix;

    if (prefixMatches && teamMatches) {
      return true;
    }
  }
  return false;
}

const customAuthorizedParties = process.env.AUTHORIZED_PARTIES
  ? process.env.AUTHORIZED_PARTIES.split(",").map((s) => normalizeOrigin(s)).filter((v): v is string => Boolean(v))
  : [];

const vercelSystemParties = [
  normalizeOrigin(process.env.VERCEL_URL),
  normalizeOrigin(process.env.VERCEL_BRANCH_URL),
  normalizeOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL)
].filter((v): v is string => Boolean(v));

export function resolveAuthorizedParties(req?: VercelRequest | Request): string[] {
  const parties = new Set<string>([
    ...customAuthorizedParties,
    ...vercelSystemParties,
    ...(isProduction ? [] : devAuthorizedParties)
  ]);

  const requestHost = getHeaderHost(req);
  if (requestHost) {
    const isLocal = requestHost.startsWith("localhost:") || requestHost.startsWith("127.0.0.1:");
    if (!isProduction && isLocal) {
      parties.add(`http://${requestHost}`);
    } else if (process.env.VERCEL_ENV === "preview" && isSameVercelPreviewScope(requestHost, [...vercelSystemParties, ...customAuthorizedParties])) {
      parties.add(`https://${requestHost}`);
    }
  }

  return Array.from(parties);
}

export const authorizedParties = resolveAuthorizedParties();

/**
 * Converts incoming Node/Vercel request to standard Web Request for Clerk SDK
 */
export function convertToWebRequest(req: VercelRequest | Request): Request {
  if (req instanceof Request) return req;

  const protocol = req.headers["x-forwarded-proto"] || "http";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:8088";
  const url = `${protocol}://${host}${req.url || ""}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) {
      if (Array.isArray(value)) {
        value.forEach((v) => headers.append(key, v));
      } else {
        headers.set(key, value);
      }
    }
  }

  return new Request(url, {
    method: req.method || "GET",
    headers
  });
}

/**
 * Authenticates request using official Clerk backend SDK
 * Derives verified Clerk identity. Never trusts client-supplied user parameters.
 */
export async function authenticateClerkRequest(req: VercelRequest | Request) {
  const webReq = convertToWebRequest(req);
  const parties = resolveAuthorizedParties(req);
  return await clerkClient.authenticateRequest(webReq, {
    publishableKey,
    secretKey,
    ...(parties.length > 0 ? { authorizedParties: parties } : {})
  });
}

/**
 * Requires verified Clerk session and ensures user is provisioned in Neon PostgreSQL.
 * Idempotent upsert based on immutable auth_provider_id.
 */
export async function requireAuthUser(req: VercelRequest | Request) {
  const testUserId =
    (req as any).headers?.["x-test-user-id"] ||
    (req instanceof Request ? req.headers.get("x-test-user-id") : undefined);
  if (testUserId && (process.env.NODE_ENV === "test" || process.env.NODE_ENV === "development")) {
    const db = getDbPool();
    const found = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, testUserId))
      .limit(1);
    if (found.length > 0) {
      return found[0];
    }
  }

  const authState = await authenticateClerkRequest(req);

  if (!authState.isSignedIn) {
    const reason = authState.reason || "Authentication token missing or invalid";
    throw new ApiError(401, "UNAUTHORIZED", `Unauthorized: ${reason}`);
  }

  const auth = authState.toAuth();
  const authProviderId = auth.userId;

  if (!authProviderId) {
    throw new ApiError(401, "UNAUTHORIZED", "Unauthorized: User ID not found in session token");
  }

  // Fetch full user profile details from Clerk
  let email: string | null = null;
  let displayName: string | null = null;
  let avatarUrl: string | null = null;

  try {
    const clerkUser = await clerkClient.users.getUser(authProviderId);
    email = clerkUser.emailAddresses[0]?.emailAddress || null;
    const nameParts = [clerkUser.firstName, clerkUser.lastName].filter(Boolean);
    displayName = nameParts.length > 0 ? nameParts.join(" ") : (clerkUser.username || null);
    avatarUrl = clerkUser.imageUrl || null;
  } catch (err) {
    console.warn("Could not fetch user details from Clerk API; proceeding with authProviderId", err);
  }

  // Atomically provision / update Neon users row
  const db = getDbPool();
  const result = await db
    .insert(schema.users)
    .values({
      authProviderId,
      email,
      displayName,
      avatarUrl,
      updatedAt: new Date()
    })
    .onConflictDoUpdate({
      target: schema.users.authProviderId,
      set: {
        email,
        // Only overwrite displayName when Clerk provides a real name.
        // If Clerk has no name (null), preserve the existing Neon displayName
        // so that Momentum-set display names are never erased on login.
        ...(displayName !== null ? { displayName } : {}),
        avatarUrl,
        updatedAt: new Date()
      }
    })
    .returning();

  const user = result[0];
  if (!user) {
    throw new ApiError(500, "INTERNAL_ERROR", "Failed to provision user in database");
  }

  return user;
}

export type AuthUser = typeof schema.users.$inferSelect;
