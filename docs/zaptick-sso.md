# Login with Zaptick: contract

Kartos uses Zaptick as an identity provider (OAuth 2.0 authorization-code style).
Kartos side is implemented in `src/app/api/auth/zaptick`. **The Zaptick side does
not exist yet** and must be added to the Zaptick repo before the button works.

## Zaptick must provide

### 1. `GET /sso/authorize?client_id&redirect_uri&state`
- Validate `client_id` and that `redirect_uri` exactly matches a registered URI
  (`{APP_URL}/api/auth/zaptick/callback`).
- If the visitor has no Zaptick session, send them to `/login` and return here.
- Show a one-line consent ("Kartos wants to see your name and email").
- Create a single-use code (random, ~60 s expiry) tied to the user and client.
- Redirect to `redirect_uri?code=...&state=<unchanged>`.
- On denial redirect with `?error=access_denied&state=...`.

### 2. `POST /api/sso/token` (server to server)
Body: `{ code, client_id, client_secret, redirect_uri }`
- Verify secret, code (single use, unexpired), and `redirect_uri` match.
- Respond `200 { sub, email, email_verified, name, picture }`.
  `sub` is the stable Zaptick user id. `email_verified` must be true only if
  Zaptick has verified the address.

## Kartos env
`ZAPTICK_BASE_URL`, `ZAPTICK_SSO_CLIENT_ID`, `ZAPTICK_SSO_CLIENT_SECRET`.

## Security notes
- Codes are single use and expire in about a minute.
- `state` is verified against an httpOnly cookie on the Kartos side (CSRF).
- Kartos never receives a Zaptick password or session token.
- Accounts are matched by verified email, so Google and Zaptick sign-ins for the
  same email land on one Kartos user.
