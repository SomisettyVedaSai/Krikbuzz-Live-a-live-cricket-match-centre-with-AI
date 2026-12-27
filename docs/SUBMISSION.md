# Before you submit

The form closes on Sunday 27 December 2026 at 11:59 PM IST, and links lock when you submit.

| Item on the form | State | How to be sure |
|---|---|---|
| Repository is public, with commits across the five days | **Yours to do** | This folder comes without git history. Commit in the repository you already have, so that its earlier commits stay |
| No secrets in the repository or its history | **Files are clean. Check the history in your repository** | `python tools/check_secrets.py` reads every past commit too. GitHub Actions runs it on each push |
| Live link works in an incognito window | **Yours to do** | Put it online ([SETUP.md](SETUP.md)), run `python tools/check_live.py https://your-site`, then open the link in a private window on a phone |
| README.md: setup | Done | [Start it](../README.md#start-it) |
| README.md: `.env.example` | Done | [.env.example](../.env.example), every setting explained, no real values |
| README.md: test logins | Done | [Test logins](../README.md#test-logins) |
| README.md: feature status | Done | [What works, and how it was checked](../README.md#what-works-and-how-it-was-checked) |
| README.md: AI usage log | Done. **One row is waiting for you**: the changes made between 2.0 and 3.0 | [AI usage log](../README.md#ai-usage-log) |
| ARCHITECTURE.md: diagram | Done | [The idea](../ARCHITECTURE.md#the-idea) |
| ARCHITECTURE.md: data model | Done | [Data](../ARCHITECTURE.md#data) |
| ARCHITECTURE.md: trade-offs | Done | [Choices and their costs](../ARCHITECTURE.md#choices-and-their-costs) |
| Required endpoints and tool names kept exactly | Done | `backend/tests/test_contract.py`, and `check_live.py` against your link. The brief names no tools, only endpoints |

## If a secret did get committed

1. Make a new key at the provider and delete the old one. Do this first: the old one has been public.
2. Remove it from the history with [git filter-repo](https://github.com/newren/git-filter-repo), then force-push.
3. Run `python tools/check_secrets.py` again.

## The admin password

`AdminPass123!` is printed in the README so that judges can use it. On a public site that means anyone can bowl balls in the demo match. If you set your own `SEED_ADMIN_PASSWORD`, tell the judges where to find it, but don't write it in the repository.

## What you built, in 3 lines (600 characters)

A draft of 444 characters. Change it to your own words, because the interview starts from it.

> A live cricket match centre that rebuilds every ball in 3D from its record and labels what is known and what is guessed. You can also bat a Super Over yourself.
> FastAPI, WebSockets, Postgres or SQLite, Redis for two servers; React and three.js. One scorer feeds the score, 3D, charts and AI, and AI may word an answer but never supply a number.
> Next: follow live matches ball by ball, send smaller score updates, and test far beyond 1,000 fans.

## Last look

- [ ] Add a free AI key on the live site and watch an AI line appear. AI features carry 18 points.
- [ ] Turn on alerts on a phone and see one arrive.
- [ ] Ask a question by voice.
- [ ] Play a Super Over on a phone.
- [ ] Open `backend/app/engine.py`, `hub.py` and `superover.py` and explain each to someone. The form asks you to confirm that you understand every line.
