# Setup

## Development

Two terminals. The web server on 5173 passes `/api` and `/ws` to the API on 8000.

```bash
cd backend
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
```

```bash
cd frontend
npm ci
npm run dev                                            # http://localhost:5173
```

## Settings and free keys

```bash
cp .env.example .env
```

A blank line means the default, and nothing is required on your own machine. Restart the server after a change. **System status**, linked at the foot of every page, shows which keys were found and how much of each daily budget is used.

| Key | Where to get it | What it adds | Free limit when checked, 26 December 2026 |
|---|---|---|---|
| `GROQ_API_KEY` | https://console.groq.com/keys | AI wording | 100 requests a day and 10 a minute for each model |
| `GEMINI_API_KEY` | https://aistudio.google.com/apikey | AI wording | Shown in AI Studio for your project |
| `OPENROUTER_API_KEY` | https://openrouter.ai/keys | AI wording | 50 requests a day and 20 a minute on free models |
| `CRICKETDATA_API_KEY` | https://cricketdata.org | Following live matches | 100 requests a day |
| `SPORTMONKS_API_KEY` | https://www.sportmonks.com/cricket-api | Following live matches | One page describes a free plan, the pricing page starts at EUR 29 a month. Check before relying on it |

Limits change. Set the matching `_DAILY_LIMIT` in `.env` to your own figure.

### Following a live match

1. Add a cricket data key and restart.
2. Sign in as the admin and open **Live matches**.
3. Press **Follow in 3D** on a match that is on now. Only limited-overs matches with ball-by-ball data have the button.

`LIVE_AUTO_FOLLOW=true` does it without you. With 100 requests a day the app asks about every two and a half minutes for four hours, so the match runs that far behind. These two connections have only been tested with sample data. If one fails, the reason is in the server log, and the parser is in `backend/app/providers/`.

## Database

SQLite is used until `DATABASE_URL` is set. For PostgreSQL:

```
DATABASE_URL=postgresql://user:password@host:5432/krikbuzz
```

Tables are created and upgraded on start. A version 1.0 database is upgraded in place; copy it first anyway. To run migrations yourself: `cd backend && alembic upgrade head`.

## The demo match

It runs by itself. To steer it, sign in as the admin, open the match and press **Match controls**: pause, choose any kind of ball, or play a passage such as a batting collapse. Real matches can be paused or restarted, not changed.

The four real matches start part way through on a new installation. When one ends it starts again from the first ball, and a full match takes about 37 minutes.

## Two servers

```bash
echo "SECRET_KEY=$(python -c 'import secrets; print(secrets.token_urlsafe(48))')" >> .env
docker compose up --build                              # http://localhost:8000
docker compose stop api-1                              # the match carries on
```

## Tests

```bash
cd backend && pytest
cd frontend && npm test && npm run typecheck
python tools/load_test.py ws://localhost:8000 --clients 50 --seconds 30
python tools/load_test.py ws://localhost:8000 --clients 1000 --seconds 40 --drop 0.2     # raise the limit first: ulimit -n 4096
pip install playwright && playwright install chromium
python tools/browser_check.py http://localhost:8000 --shots shots
```

Test your live link with the load test too: `python tools/load_test.py wss://your-site --clients 50`. The delay it prints compares your clock with the server's, so an odd figure there may only mean the clocks differ. "Complete, ordered, no repeats" is reliable.

## Putting it online

The app keeps WebSockets open and bowls balls all day, so it needs a host that runs a container continuously. Vercel and Netlify can host the web app but not the server.

**One container.** `render.yaml` sets this up on Render: New, Blueprint, choose your repository, and fill in the values it asks for. Any host that builds a Dockerfile works the same way. Set:

| Setting | Value |
|---|---|
| `APP_ENV` | `production` |
| `SECRET_KEY` | A random value of 32 characters or more. The server will not start with a known one |
| `SEED_ADMIN_PASSWORD` | Your own |
| `DATABASE_URL` | A PostgreSQL address, if accounts and scores must survive a restart |

Before you share the link:

- Check the free plan's rules. Free instances are often put to sleep when nobody visits, and their disk is wiped on restart. The hackathon asks for the link to work until 31 January.
- Push alerts, voice input and installing the app need `https`. Hosts provide it.
- Run `python tools/check_live.py https://your-site`. It checks the contract from outside, with no account.
- Open the link in a private window on a phone.

**Web app and server apart.** Build the web app with `VITE_API_BASE_URL=https://your-server` and `VITE_WS_BASE_URL=wss://your-server`, use `backend/Dockerfile` for the server, and set `CORS_ORIGINS` to the web app's address. The web host must send every path to `index.html`.
