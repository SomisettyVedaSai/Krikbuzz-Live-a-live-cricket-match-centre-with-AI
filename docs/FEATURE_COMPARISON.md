# Before and after

The table compares version 1.0 with 2.0. Version 3.0 is listed under it. "Checked by" names the evidence. Where something could not be tested here, it says so.

| Feature | Version 1.0 | Version 2.0 | Checked by |
|---|---|---|---|
| 3D match view | Flat canvas drawing | three.js ground, posed players, 17 batting actions, 6 cameras, replay with speed control | 13 tests over 684 kinds of ball; screenshots; browser check. Frame rate on a real graphics card was not measured |
| Honesty about the scene | None | Three labels, and a list for each ball of what is recorded and what is estimated | `recon.test.ts` |
| Low-end devices | None | Three quality levels, automatic step down, flat view, reduced motion | Browser check. Step down not tested on a real slow phone |
| Real matches | None | Four T20 internationals from open data | Played to the official result in tests |
| Live matches | Score list, with sample data mixed in | Score list with no samples; ball by ball with a free key | List seen working. Ball by ball tested with sample data only |
| Demo match | Gaps up to 14.5 s | A ball every 2.6 s | Browser check times the balls as they arrive |
| Catch-up after losing signal | Lost balls in one case | None lost, and a reel of the big moments missed | `test_realtime.py`, load test, browser check |
| Scorecard | Basic | Batting, bowling, extras, partnerships, fall of wickets, elevens, phases, any past ball | `test_matches.py` |
| Analytics | Worm, Manhattan, wagon wheel, pitch map | Those, plus run rates, momentum, turning points, match-ups, comparisons, filters, what-if. Click a ball to watch it | `test_matches.py`, browser check |
| Win probability | Formula | Model tested on 227 later matches | `tools/train_match_model.py` |
| Ask the match | Limited set, number check | About 30 calculations, evidence, "watch this ball" links, rules, voice | 20 tests |
| Commentary | One AI request a ball | Instant line, then an AI line checked against the ball; Hindi; radio | Tests; run with a stand-in model |
| Predictions | Worked, with a race | Race closed, two overs ahead, three open bots to beat | `test_predictions.py` |
| Chat | Worked | Fewer false blocks, Hindi and Hinglish rules | 32 cases |
| Polls, moments, badges, reactions | Reactions only | All four | `test_fans.py`, browser check |
| Stadium Eats | None | Menu, cart, seat or pickup, simulated status, cancel. Labelled a demo throughout | `test_fans.py`, browser check |
| Personalisation | None | Favourite teams and players, theme, language, alert choices | Browser check |
| Push alerts | Never sent | Sent; wickets, sixes and fours to choose from | Test server only |
| Offline | Snapshot | Snapshot, clear notice, catch-up | Browser check |
| Two servers | Set up, would not start | Works, with takeover | Docker Compose, server killed under load |
| Database changes | Tables created once | Migrations, and a version 1.0 database is kept | `test_migrations.py`; the original database file upgraded with its 853 balls; new database on PostgreSQL 16 |
| Accessibility | Some labels | No automatic violations on 12 pages in both themes at two sizes | axe, WCAG 2.1 A and AA rules. Not tried by a person using a screen reader |
| Tests | 7 | 104 server tests, 14 scene tests, load test, 19-step browser check | Re-run on Windows (Python 3.13.3, Node v22.20.0): 104/104 pytest, 14/14 vitest, clean `tsc` & `vite build` |

## New in version 3.0

| Change | Before | Now | Checked by |
|---|---|---|---|
| Look | Near-black green, uppercase labels, equal boxes | Cobalt, marigold and wicket red; day and night versions; Anek typeface with a Hindi sibling | Screenshots at 1366 and 390 pixels; contrast by axe; chart colours by a colour-blindness check |
| Finding your way | Two stacked menus | One sidebar on a laptop, a bar and five tabs on a phone | Browser check |
| Match page | A long scroll | One screen: ground, controls and overs on the left; commentary, this ball and win chance in tabs on the right | Browser check |
| Logo | A letter in a square | A K made from a bat and the ball leaving it | |
| Super Over | None | Daily over and a ladder, in 3D or flat | `test_superover.py`, `superover.test.ts`, browser check; on PostgreSQL 16 with eight taps at once |
| Match story | None | Up to seven cards from the stored balls | Browser check |
| Rewrite a ball | None | Win chance as it was and as imagined | `test_superover.py`, browser check |
| Guided tour | None | Six stops, about a minute | Browser check |
| Checks before going public | None | `check_secrets.py`, `check_live.py`, GitHub Actions | Run here against a local server. The Actions file has not run on GitHub yet |

Now: 112 server tests, 18 scene and game tests, a 23-step browser check.

## Load results

Measured on one two-core machine that ran the server, the database and all the clients at once. Expect other figures elsewhere.

| Test | Balls | Median | 95% | Worst | Clients with every ball, in order, once |
|---|---|---|---|---|---|
| 50 clients, one server, SQLite (Windows, latest run) | 5 | 4.5 ms | 15.1 ms | 17.0 ms | 50 of 50 (10 dropped & caught up, 0 errors) |
| 50 clients, one server, SQLite | 12 | 1.8 ms | 2.9 ms | 3.2 ms | 50 of 50 |
| 1,000 clients, one server, SQLite | 18 | 21 ms | 37 ms | 43 ms | 1,000 of 1,000 |
| 50 clients, two servers, nginx, PostgreSQL, Redis | 10 | 4.3 ms | 6.5 ms | 87 ms | 50 of 50 |
| 1,000 clients, same setup | 17 | 42 ms | 80 ms | 90 ms | 1,000 of 1,000 |
| 200 clients, bowling server killed | 17 | 8.5 ms | 16 ms | 20 ms | 200 of 200 |

In each of these except the last, a tenth of the clients dropped out and came back. In the last, half were cut off by the crash as well.

**100,000 fans has not been tested**, and nothing here should be read as a claim that it has. The architecture notes say what would break first.
