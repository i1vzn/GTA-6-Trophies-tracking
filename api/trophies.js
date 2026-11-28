// Serverless function: signs in to PSN with your NPSSO token (kept secret on Vercel),
// fetches your GTA VI trophies, and hides any hidden trophy you haven't earned yet.
import {
  exchangeNpssoForAccessCode,
  exchangeAccessCodeForAuthTokens,
  exchangeRefreshTokenForAuthTokens,
  getUserTitles,
  getTitleTrophies,
  getUserTrophiesEarnedForTitle,
} from "psn-api";

const GAME_NAME = process.env.GAME_NAME || "Grand Theft Auto VI";

// Reused while the server instance stays warm, so we don't sign in on every request.
let auth = null; // { accessToken, refreshToken, expiresAt, refreshExpiresAt }
let title = null; // { npCommunicationId, npServiceName }

async function getAuth() {
  const now = Date.now();
  if (auth && auth.expiresAt > now + 60_000) return auth;
  let tokens;
  if (auth && auth.refreshExpiresAt > now + 60_000) {
    tokens = await exchangeRefreshTokenForAuthTokens(auth.refreshToken);
  } else {
    const npsso = (process.env.NPSSO || "").trim();
    if (!npsso) throw Object.assign(new Error("NPSSO is not set"), { code: "no_npsso" });
    const code = await exchangeNpssoForAccessCode(npsso);
    tokens = await exchangeAccessCodeForAuthTokens(code);
  }
  auth = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: now + tokens.expiresIn * 1000,
    refreshExpiresAt: now + (tokens.refreshTokenExpiresIn || 0) * 1000,
  };
  return auth;
}

async function findTitle(authz) {
  if (title) return title;
  if (process.env.GTA_NP_ID) {
    title = { npCommunicationId: process.env.GTA_NP_ID, npServiceName: "trophy2" };
    return title;
  }
  const want = GAME_NAME.toLowerCase();
  for (let offset = 0; offset < 2000; offset += 200) {
    const res = await getUserTitles(authz, "me", { limit: 200, offset });
    const hit = (res.trophyTitles || []).find((t) =>
      t.trophyTitleName.toLowerCase().replace(/[™®]/g, "").includes(want)
    );
    if (hit) {
      title = { ...hit };
      return title;
    }
    if (!res.nextOffset) break;
  }
  throw Object.assign(new Error(`"${GAME_NAME}" not found on this account`), { code: "no_title" });
}

export default async function handler(req, res) {
  try {
    const a = await getAuth();
    const authz = { accessToken: a.accessToken };
    const t = await findTitle(authz);
    const opts = { npServiceName: t.npServiceName || "trophy2" };

    const [defs, mine, summary] = await Promise.all([
      getTitleTrophies(authz, t.npCommunicationId, "all", opts),
      getUserTrophiesEarnedForTitle(authz, "me", t.npCommunicationId, "all", opts),
      getUserTitles(authz, "me", { limit: 50 }).catch(() => null),
    ]);
    const live = summary?.trophyTitles?.find((x) => x.npCommunicationId === t.npCommunicationId) || t;

    const earnedById = new Map((mine.trophies || []).map((x) => [x.trophyId, x]));
    const trophies = (defs.trophies || []).map((d) => {
      const u = earnedById.get(d.trophyId) || {};
      const earned = !!u.earned;
      const masked = d.trophyHidden && !earned; // spoiler guard: never send hidden details
      return {
        id: d.trophyId,
        type: d.trophyType,
        hidden: !!d.trophyHidden,
        earned,
        earnedAt: earned ? u.earnedDateTime || null : null,
        name: masked ? null : d.trophyName || null,
        detail: masked ? null : d.trophyDetail || null,
        icon: masked ? null : d.trophyIconUrl || null,
        rate: u.trophyEarnedRate || null,
        progress: masked ? null : u.progress ?? null,
        target: masked ? null : d.trophyProgressTargetValue || null,
      };
    });

    res.setHeader("Cache-Control", "s-maxage=120, stale-while-revalidate=600");
    res.status(200).json({
      game: live.trophyTitleName || GAME_NAME,
      icon: live.trophyTitleIconUrl || null,
      psnProgress: live.progress ?? null,
      earnedCounts: live.earnedTrophies || null,
      definedCounts: live.definedTrophies || null,
      lastUpdated: live.lastUpdatedDateTime || null,
      fetchedAt: new Date().toISOString(),
      trophies,
    });
  } catch (err) {
    const msg = String(err && err.message || err);
    const expired = /npsso|access code|401|403|invalid_grant|unauthorized/i.test(msg) || err.code === "no_npsso";
    auth = null;
    res.setHeader("Cache-Control", "no-store");
    res.status(expired ? 401 : 500).json({
      error: err.code || (expired ? "npsso_expired" : "psn_error"),
      message: expired
        ? "PSN sign-in failed. Your NPSSO token is missing or expired — get a new one and update it in Vercel."
        : msg.slice(0, 200),
    });
  }
}
