# Krikbuzz Live

A live cricket match centre. Every ball reaches every fan in well under a second, and each one is played out on a 3D ground built from the match record: the right batter, the right bowler, the real result, and a label that says what was recorded and what was guessed.

**Live demo:** https://krikbuzz-live-4vcp.onrender.com

![Home](docs/images/home.jpg)

- **Real matches.** Four India T20 internationals, replayed ball by ball from Cricsheet's open data. One of them has Virat Kohli facing Trent Boult.
- **A demo match that never stops.** Room `demo` bowls a ball every 2.6 seconds, forever.
- **Live matches.** With a free data key the app can follow a match being played now. Without one it shows live scores only.
- **Super Over.** Six balls, two wickets, and you bat: read the field, choose a gap, time the swing. Everyone gets the same over each day.
- **Match story.** A whole match in a few cards, each with its moment ready to watch in 3D.
- **Works with no keys at all.** AI keys make the wording livelier. They are never the source of a fact.

| The match view: Boult to Kohli, 2017 | Super Over | Match story |
|---|---|---|
| ![Match view](docs/images/match-3d.jpg) | ![Super Over](docs/images/super-over.jpg) | ![Match story](docs/images/story.jpg) |

New here? Press **Take the one-minute tour** on the front page.

## Start it

You need Python 3.11 or newer (tested on 3.13) and Node 22.12 or newer.

```bash
# 1. The web app
cd frontend
npm ci
npm run build

# 2. The server, which also serves the web app
cd ../backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```

Open http://localhost:8000. The database is created on the first start. [docs/SETUP.md](docs/SETUP.md) covers development mode, free keys, PostgreSQL, two servers, tests and putting it online. Every setting is listed with a comment in [.env.example](.env.example); copy it to `.env` only if you want to change one.

### Test logins

| Role | Email | Password |
|---|---|---|
| Admin | `admin@krikbuzz.live` | `AdminPass123!` |
| Fan | `fan@krikbuzz.live` | `FanPass123!` |

These passwords are public because they are printed here. Set `SEED_ADMIN_PASSWORD` before the first start of any site strangers can reach.

## What works, and how it was checked

| Requirement | Status | Checked by |
|---|---|---|
| M1 Accounts and roles | Works | Contract test, `test_security.py` |
| M2 Live feed and scorecard | Works | Four real matches played to their official result in tests; 3,459 of 3,461 archived T20 internationals match (`tools/verify_scoring.py`) |
| M3 Real time and catch-up | Works | `test_realtime.py`; 1,000 clients, every ball, worst delay 43 ms on one server |
| M4 Predictions | Works | `test_predictions.py`, including picks racing the first ball |
| M5 Chat, limit, moderation | Works | Contract test, 32 moderation cases. The AI moderator was only run against a stand-in model |
| M6 AI commentary and Ask | Works | `test_ai_guardrails.py`. Real AI providers have not been run: no keys were available |
| M7 Phone, loading, error and keyboard use | Works | `tools/browser_check.py`, axe scan of 14 pages in both themes |
| G1 Two servers with Redis | Works | Docker Compose, 1,000 clients through nginx, one server killed mid-match |
| G2 Innings summary | Works | Tests, and seen in the app |
| Super Over | Works | `test_superover.py`, `superover.test.ts`, a full over played in the browser check. How early or late a swing was is measured in the browser, so a determined cheat could send a perfect time |
| Match story, rewrite a ball, guided tour | Works | Browser check, and `test_superover.py` for the rewrite figures |
| Push alerts | Partly checked | Signing and sending are tested against a local server. Not yet seen arriving from a real push service |
| Offline scorecard | Works | `tools/browser_check.py` |
| Voice questions | Partly checked | Uses the browser's speech recognition. Not tested with a microphone |
| Following a live match | Not proven | Written from the providers' documentation and tested with sample data. Needs your free key |

Full lists: [submission check](docs/SUBMISSION.md), [hackathon checklist](docs/HACKATHON_CHECKLIST.md), [before and after](docs/FEATURE_COMPARISON.md), [audit of version 1.0](docs/AUDIT.md).

## API

| | Path | |
|---|---|---|
| GET | `/api/health` | `{ "status": "ok" }` |
| POST | `/api/auth/signup`, `/api/auth/login` | `{ token, user }` |
| GET | `/api/matches`, `/api/matches/:id` | Add `?at=<seq>` for the match as it stood after that ball |
| GET | `/api/matches/:id/balls?since=<seq>` | `{ balls }`, every ball after `seq` |
| WS | `/ws?matchId=<id>&since=<seq>` | Missed balls first, then live ones, `"type": "ball"` with a rising `seq` |
| POST | `/api/matches/:id/predictions` | `{ innings, over, bucket }`, bucket `0-5`, `6-10` or `11+` |
| GET | `/api/matches/:id/leaderboard` | |
| POST | `/api/matches/:id/chat` | 429 over the limit, 422 if blocked |
| POST | `/api/matches/:id/ask` | `{ answer, refused, evidence, ... }` |
| POST | `/api/matches/:id/simulate` | Admin only |
| GET | `/api/matches/:id/rewrite?seq=&runs=&wicket=` | Win chance if one ball had gone differently |
| POST | `/api/superover`, `/api/superover/:id/swing` | A game, and one swing in it |

The rest is at `/docs` on a running server.

## Tests

```bash
cd backend && pip install -r requirements-dev.txt && pytest       # 113 tests
cd frontend && npm test                                           # 18 tests, 684 kinds of ball
python tools/load_test.py ws://localhost:8000 --clients 50        # against a running server
python tools/browser_check.py http://localhost:8000               # needs: pip install playwright
python tools/check_live.py https://your-site.example              # the contract, from outside, with no account
python tools/check_secrets.py                                     # files and every past commit
```

## Where things are

```
backend/app/engine.py        the one scorer every ball passes through
backend/app/hub.py           WebSocket delivery, catch-up, Redis
backend/app/providers/       sources of balls: archive replay, CricketData.org, Sportmonks
backend/app/analyst.py       Ask the match
backend/app/superover.py     the rules of Super Over
backend/app/llm_router.py    free AI keys and their daily budgets
frontend/src/three/recon.ts  turns a ball record into a timed 3D plan
frontend/src/three/          ground, players, cameras
frontend/src/pages/          one file per screen
tools/                       model training, data building, load and browser checks
```

[ARCHITECTURE.md](ARCHITECTURE.md) explains the design. [docs/INNOVATIONS.md](docs/INNOVATIONS.md) covers what is new here, [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) lists data, licences and limits, and [docs/PRESENTATION.md](docs/PRESENTATION.md) helps you prepare to present it.

## AI usage log

| Where | Tool | What it did |
|---|---|---|
| Version 1.0 | Antigravity AI Assistant | Helped design and write the first FastAPI and React version |
| Version 2.0 | Claude (Anthropic) | Audited version 1.0, then wrote most of the version 2.0 code, tests and documents from a written brief |
| Between 2.0 and 3.0 | AI-assisted and manual edits | Left-hander and no-ball fixes in the 3D scene, night sky, Eats search, dialog animations, keyboard help |
| Version 3.0 | Claude (Anthropic) | Redesigned the look, layout and logo; wrote Super Over, Match story, the ball rewrite, the tour, the CI file and the checking tools, with their tests, from a written brief |
| Post-3.0 hardening | Antigravity AI Assistant | Added `POST /api/push/test`, fixed empty push-kind handling and notification deep links, hardened Voice Ask multi-phrase capture and playback reset, and verified the live Render deployment |
| Running app, commentary | Free models through Groq, Gemini or OpenRouter | Words a line from one ball's record. Every line is checked against that record and dropped if it adds anything |
| Running app, Ask the match | Same | May pick which calculation to run and reword the result. The numbers come from the database |
| Running app, moderation and summaries | Same | A second opinion on chat after the rules; rewording of three highlights |

## Licences

Code: MIT. Match data: [Cricsheet](https://cricsheet.org), ODC-BY 1.0. Player figure: made from MakeHuman, CC0. Fonts: Anek Latin and Anek Devanagari, SIL Open Font License. No player photographs, team badges or brand logos are included. See [docs/ASSETS.md](docs/ASSETS.md).
