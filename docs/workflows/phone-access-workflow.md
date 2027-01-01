# Phone access over Tailscale

Use the whole app from a phone while the computer is on. Nothing is stored for offline use: with the computer off or asleep, the phone shows that it cannot reach PiggyNest.

```text
phone → https://<computer>.<tailnet>.ts.net:10443
      → tailscale serve (HTTPS ends here)
      → http://127.0.0.1:4174   the built pages
      → http://127.0.0.1:8000   the backend, only for /api
```

## Set up once

1. Install [Tailscale](https://tailscale.com/download) on the computer and the phone, and sign in to the same account. Turn on MagicDNS and HTTPS certificates in the [admin console](https://login.tailscale.com/admin/dns). The computer's name then appears in public certificate logs, so rename it first if it says something private.
2. Find the computer's exact name with `tailscale status --json` (`Self` → `DNSName`, without the final dot) and put it in `frontend/.env`, which Git ignores:

   ```bash
   PIGGYNEST_ALLOWED_HOSTS=your-computer.your-tailnet.ts.net
   ```

3. Let Tailscale pass the address on. It stays set after a restart:

   ```bash
   tailscale serve --bg --https=10443 http://127.0.0.1:4174
   ```

## Every time

1. In the repository root, run `python3 start.py`. It builds the pages and runs them with the backend; rerun it after the code changes. With a development backend already running, run `npm run phone` in `frontend/` instead.
2. On the phone, with Tailscale connected, open `https://<computer>.<tailnet>.ts.net:10443` and enter your password. With several accounts, set `UNLOCK_EMAIL` in `backend/.env` first, or sign in with email once. Chrome's menu can add it to the home screen.

Set `SECRET_KEY` in `backend/.env`, or every backend restart ends the phone's session.

## Limits that must stay

- Use `tailscale serve` only, never `tailscale funnel`, which is public. Funnel does not support port 10443.
- The pages and the backend listen on `127.0.0.1` only, so other devices on the same Wi-Fi cannot reach them.
- Only names listed in `PIGGYNEST_ALLOWED_HOSTS` are answered; others get 403. `*` and `.ts.net` are ignored.
- The computer's own `npm run dev` is unchanged.

## When it does not open

| What you see | Cause |
| --- | --- |
| Loads forever, or the phone finds no server | The computer is asleep, or Tailscale is off on one side (`tailscale status`) |
| 502 | `start.py` (or `npm run phone`) is not running |
| 403 | The name in `PIGGYNEST_ALLOWED_HOSTS` is missing or different; restart `start.py` after changing it |
| The unlock page says it could not reach PiggyNest | The backend is not running |

To stop: `tailscale serve --https=10443 off`.
