# Audit of version 1.0

What was wrong in the project as it was handed over, how each problem was found, and what was done. "Reproduced" means it was made to happen on the original code. "Read" means it was seen in the code and not run.

The original's own checks did pass: 7 tests, a clean build, and the required endpoints with their documented responses. All of those endpoints are unchanged, and the original contract test runs unmodified against version 2.0.

## Security

| Problem | Found | Now |
|---|---|---|
| Anyone could download the server's `.env` with `/..%2f..%2f.env`, and the whole database the same way. That exposes the signing key, so anyone could have made themselves admin | Reproduced | Only files listed at start-up are served. Six attack paths are tested |
| Push subscriptions accepted any address, so the server could be made to send requests anywhere | Read | Only the real browser push services are accepted |
| No limit on password guesses | Read | 10 a minute for each address and account |
| The server would start in production with the signing key printed in the example file | Read | It refuses to start |
| The Gemini key was sent in the web address, where logs keep it | Read | Sent in a header, and tested |
| Cross-site access allowed from everywhere, with credentials | Read | Credentials off, origins configurable |

**If version 1.0 was ever online, treat its `SECRET_KEY` and every API key in its `.env` as exposed and replace them.**

## Real time

| Problem | Found | Now |
|---|---|---|
| A fan who reconnected while balls were being bowled lost those balls. In one run seqs 18 to 30 never arrived | Reproduced | Rewritten, with a test for exactly this |
| The demo paused for 7.5 seconds between innings and 14.5 between matches. The brief asks for a ball at least every 3 seconds | Reproduced | Longest gap seen on one server: 2.6 seconds |
| A prediction could be accepted just after its over had begun, because the check and the ball were not one step | Read | Both take the same lock. Twelve fans racing the first ball are tested |
| A prediction for an over cut short by the end of the match was never scored | Read | Settled when the innings ends |
| One slow phone could hold up the broadcast | Read | Each fan has a queue of their own |
| Only one of two servers bowled, so losing it stopped the match | Read | Either server can take over |
| Password hashing blocked the live feed while it ran | Read | Moved to a thread |
| The demo's ball history grew without limit | Read | The last six runs of a looping match are kept |

## Scoring and data

| Problem | Found | Now |
|---|---|---|
| A dismissed batter stayed at the crease on the scoreboard | Reproduced | The next pair is stored with each ball |
| "T. David" was in both demo teams, so his runs and wickets were added together | Reproduced | Squads share no names |
| Simulated matches used the names of real players with made-up scores | Read | Those squads are invented people. Real names appear only with real data |
| Shot direction was random and did not match the shot. A cover drive could go to fine leg | Reproduced | Shot, direction, distance and result are chosen together |
| No maidens, free hits, penalty runs, or byes off a no-ball | Read | Scored under the laws, checked against 3,461 real matches |
| The leaderboard started with invented points | Read | Removed. Points come only from settled picks |

## AI

| Problem | Found | Now |
|---|---|---|
| The default Groq model was shut down in August 2026 | Checked online | Current models, all changeable in `.env` |
| About 39 AI requests a minute by calculation, against free plans of 50 to 100 a day | Read | Six balls to a request, daily budgets, and questions keep a reserved share |
| A real number given to the wrong player passed the check. "Sharma has 38 runs" was accepted when 38 was the team's total | Read | Numbers are tied to the name beside them |
| Most questions got a generic reply | Read | About 30 calculations, with evidence |

## Features that did not do what they said

| Problem | Found | Now |
|---|---|---|
| Push alerts never sent anything. The key was in a format the signer could not read | Reproduced | Signed requests reach a test server |
| The "3D stadium" was a flat drawing with perspective | Read | A real 3D scene |
| The world scores page filled in sample matches marked as live, and guessed formats | Read | Only what the feed says. Empty when there is nothing |
| `docker compose` used PostgreSQL, but the image had no PostgreSQL driver | Read | Added, built and run |

## Problems found and fixed while testing version 2.0

- The first choice for the Kohli and Boult match was the 2021 World Cup game. A test showed that Kohli did not face Boult in it, so the match is now Rajkot, 4 November 2017.
- A wide or bye that beat the keeper took the wrong path in 3D.
- Dragging the replay slider did nothing, because the page reset it before reading the new position. The browser check now moves it.
- The app did not notice a connection that had died silently. It now gives up after 13 seconds without a word from the server.
- An AI line could mention a player who was not involved in the ball.

## Additional audit and fixes (version 2.1)

| Problem | Found | Now |
|---|---|---|
| Byes off a no-ball (`noball` with `byes > 0`) didn't animate past the keeper, and `pointAt(4 * hand, ...)` double-negated left-hander bye paths in [recon.ts](../frontend/src/three/recon.ts) | Read | Checks `ball.byes > 0` and passes `pointAt(4, ...)` so left- and right-handers mirror cleanly. Regression test added in `frontend/tests/recon.test.ts` |
| End-of-over banner in commentary feed ([Centre.tsx](../frontend/src/pages/Centre.tsx)) included the ball still in flight, spoiling the 6th ball before it landed in 3D | Read | Excludes `inPlay` from `overBalls` |
| `BallFacts` memo in [Centre.tsx](../frontend/src/pages/Centre.tsx) omitted `ball.detail_level`, `view.squads`, and passed hardcoded `powerplay: false` | Read | Uses live powerplay boundary and tracks `detail_level` and `squads` |
| Scrubbing the replay slider from live mode in [MatchStage.tsx](../frontend/src/stage/MatchStage.tsx) used a 60 ms `setTimeout` race | Read | Uses a `pendingSeek` ref applied deterministically when the selected ball loads |
| `Stage.drawRoute()` and `Stage.dispose()` ([stage.ts](../frontend/src/three/stage.ts)) did not dispose route, ball, shadow, trail, disc, or kit GPU resources | Read | Added `clearRoute()` and full resource disposal |
| `WinChance` chart used static SVG `clipPath` IDs (`up`/`down`) that could collide if rendered twice; `Scorecard.tsx` cast `inn as any` for `Partnerships` | Read | Uses React `useId()` and a properly typed prop |
| Stadium Eats ([Eats.tsx](../frontend/src/pages/Eats.tsx)) lacked a search input and a mobile jump-to-cart bar | Read | Added search bar, empty-filter reset, and sticky mobile cart summary bar |
| `Ask.tsx` bypassed `api.ts` with raw `fetch(...)` and had no clear-conversation button | Read | Added typed `api.askSuggestions()` and a Clear conversation control |
| 3D atmosphere upgrades | Design review | Added procedural twilight night-sky dome with subtle stars, perimeter LED boundary pulses on 4s/6s/wickets, Hawk-Eye-style pitch bounce ring marker (tinted by tracked vs recorded vs estimated), and a keyboard-shortcut hint in the camera menu |
| Broadcast UI/UX redesign (v2.2) | User request + Modern Web Guidance | Deep obsidian-charcoal night palette with atmospheric radial lighting, top-layer dialog entry/exit animations (`@starting-style`, `allow-discrete`, `overlay`, plus `data-closing` fallback) with scroll containment (`overscroll-behavior: contain`), progressive-enhancement same-document View Transitions, container-query match cards, responsive sticky tables (`role="region"` + sticky headers), shimmer skeletons, radar live-dot pulse, TV-broadcast lower-third scoreboard with CRR chip, slanted kinetic 4/6/WICKET callouts, styled range slider track, and elevated polish across Home, Match Centre, Scorecard, Analytics, Ask AI, Predictions, Leaderboard, Fan Zone, Stadium Eats, Profile, and Status. Added `*.zip` to `.gitignore` |
