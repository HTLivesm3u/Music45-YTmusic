import { Router } from 'express';
import {
  authConfig,
  authFromRequest,
  callbackUrl,
  encodeSession,
  frontendUrl,
  resolveReturnTo,
  signState,
  tokenFromRequest,
  verifyState
} from '../auth.js';

const router = Router();

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';

function ok(res, data) {
  return res.json({ success: true, provider: 'youtube_music', data });
}

function fail(res, status, code, message) {
  return res.status(status).json({ success: false, provider: 'youtube_music', code, message });
}

// Public settings for the website: is sign-in ready, which callback URL to register.
router.get('/config', (req, res) => {
  const cfg = authConfig();
  return ok(res, {
    enabled: cfg.enabled,
    clientId: cfg.enabled ? cfg.clientId : null,
    callbackUrl: callbackUrl(req),
    scopes: cfg.scopes
  });
});

// Start Google sign-in. The website passes ?redirect=<its own URL>.
router.get('/google', (req, res) => {
  const cfg = authConfig();
  if (!cfg.enabled) {
    return fail(
      res,
      503,
      'AUTH_NOT_CONFIGURED',
      'Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the service.'
    );
  }
  const returnTo = resolveReturnTo(typeof req.query.redirect === 'string' ? req.query.redirect : '');
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', callbackUrl(req));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', cfg.scopes);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent select_account');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', signState(returnTo));
  return res.redirect(302, url.toString());
});

// Google sends the browser here after consent.
router.get('/google/callback', async (req, res) => {
  let returnTo = `${frontendUrl()}/`;
  const redirectBack = (params) => {
    const target = new URL(returnTo);
    target.hash = new URLSearchParams(params).toString();
    return res.redirect(302, target.toString());
  };

  try {
    const cfg = authConfig();
    if (!cfg.enabled) {
      return fail(
        res,
        503,
        'AUTH_NOT_CONFIGURED',
        'Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the service.'
      );
    }
    // Read the return URL from the signed state first, so even error redirects go
    // back to the website that started sign-in.
    let state = null;
    try {
      state = verifyState(req.query.state);
      returnTo = resolveReturnTo(state.r);
    } catch (_) {
      state = null;
    }
    if (typeof req.query.error === 'string' && req.query.error) {
      const message = req.query.error === 'access_denied' ? 'Sign in was cancelled.' : String(req.query.error);
      return redirectBack({ auth_error: message });
    }
    if (!state) return redirectBack({ auth_error: 'Sign in link expired. Try again.' });

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!code) return redirectBack({ auth_error: 'Google did not return a code.' });

    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: callbackUrl(req),
        grant_type: 'authorization_code'
      })
    });
    const tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenData.access_token) {
      return redirectBack({
        auth_error: tokenData.error_description || tokenData.error || 'Google token exchange failed.'
      });
    }

    const userRes = await fetch(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    const profile = await userRes.json().catch(() => ({}));
    if (!userRes.ok || !profile.sub || !profile.email) {
      return redirectBack({ auth_error: 'Could not read the Google profile.' });
    }

    const email = String(profile.email).toLowerCase();
    const sessionToken = encodeSession({
      sub: String(profile.sub),
      email,
      name: profile.name || profile.given_name || email.split('@')[0],
      picture: profile.picture || '',
      handle: `@${email.split('@')[0]}`,
      at: tokenData.access_token,
      rt: tokenData.refresh_token || '',
      atExp: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000
    });
    return redirectBack({ auth_token: sessionToken });
  } catch (error) {
    console.error('[ytmusic] auth callback error:', error?.message || error);
    return redirectBack({ auth_error: 'Sign in failed on the server. Try again.' });
  }
});

// Current account for a session token (Authorization: Bearer <token>).
router.get('/me', (req, res) => {
  if (!tokenFromRequest(req)) {
    return fail(res, 401, 'AUTH_REQUIRED', 'Sign in with Google first.');
  }
  const auth = authFromRequest(req);
  if (!auth) {
    return fail(res, 401, 'AUTH_INVALID', 'Sign in expired or is invalid. Sign in again.');
  }
  return ok(res, {
    user: {
      sub: auth.sub,
      email: auth.email,
      name: auth.name,
      picture: auth.picture || '',
      handle: auth.handle || `@${String(auth.email).split('@')[0]}`
    },
    streamingAuthorized: !!(auth.at && auth.rt)
  });
});

export default router;
