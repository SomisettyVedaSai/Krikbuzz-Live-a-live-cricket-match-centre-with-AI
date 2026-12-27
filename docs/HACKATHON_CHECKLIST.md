# Hackathon checklist

| | Requirement | Result | Evidence |
|---|---|---|---|
| M1 | Sign up, log in, `fan` and `admin` enforced on the server | **Passed** | Contract test; `test_security.py` |
| M2 | Every ball stored with a sequence number; runs, wickets, legal balls and run rate correct | **Passed** | `test_stats_engine.py`, `test_matches.py`, 3,459 of 3,461 archived matches |
| M3 | Every fan within 1 second; missed balls first, in order | **Passed** | Load test with 50 and 1,000 clients; `test_realtime.py` |
| M4 | One pick per fan per over, locked at the first ball, 10 or 3 points, live leaderboard | **Passed** | `test_predictions.py` |
| M5 | Chat, 5 messages in 10 seconds, abuse blocked with 422 | **Passed**, with one gap | Contract test, 32 cases. The rules work without a key. The AI second opinion has not met a real provider |
| M6a | A line of AI commentary for every ball, from ball data only, never holding up the feed | **Partly passed** until you add a key | Full path run with a stand-in model. With no key, lines are written from the ball record without AI |
| M6b | Ask the match: no invented numbers, refuses what it can't answer | **Passed** | `test_ai_guardrails.py` |
| M7 | Phone layout; loading, empty and error states; keyboard and screen reader basics | **Passed** | Browser check at 390 and 1366 pixels; axe scan of 14 pages |
| G1 | Two instances with Redis pub/sub | **Passed** | Docker Compose, 1,000 clients, server killed mid-match |
| G2 | Innings summary with 3 highlights | **Passed** | Tests; seen in the app |
| Bonus | Push alerts for wickets | **Partly passed** | Signed and sent to a test server. See one arrive on your phone before you claim it |
| Bonus | Installable app with an offline scorecard | **Passed** | Browser check |
| Bonus | Voice questions | **Partly passed** | Built on the browser's speech recognition. Try it with a microphone |

## Still to do before you submit

1. Add at least one free AI key to the live site, ask three questions, and watch the AI lines appear. The checklist gives 18 points to AI features.
2. Put it online. Run `python tools/check_live.py https://your-site`, then the 50-client test, against the live address.
3. Turn on alerts on a real phone and wait for a wicket.
4. Set `SEED_ADMIN_PASSWORD` if you don't want the public admin login, or keep it so that the judges can use it, and say which.
5. Push to a public repository. Commit as you go: the rules ask for commits across the five days, and one large commit at the end will show as what it is.
6. Read the code. The form asks you to confirm that you built this yourself and understand every line. The AI usage log in the README says what AI did, so keep it accurate.
