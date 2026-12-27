# Architecture

## The idea

One ball, one record, one path. A simulated ball, a replayed real ball and a ball from a live feed all become the same `Delivery` and go through the same scorer. It stores the ball with the next sequence number and broadcasts it. The scoreboard, commentary, 3D scene, timeline, charts, predictions and alerts all read that event, so they cannot disagree.

```mermaid
flowchart LR
  subgraph Sources
    S[Simulator]
    R[Archive replay<br/>Cricsheet]
    L[Live follower<br/>CricketData.org, Sportmonks]
  end
  S & R & L -->|Delivery| E[Match engine<br/>score, store, settle picks]
  E --> DB[(PostgreSQL or SQLite)]
  E -->|after commit| H[WebSocket hub]
  H <-->|pub/sub| Redis[(Redis)]
  H --> F[Fans]
  E -.->|never awaited| A[Follow-ups<br/>AI line, push alert, summary]
  A --> H
  F -->|picks, chat, questions| API[REST API]
  API --> DB
```

## What happens to a ball

1. A source makes a `Delivery`. A field the source did not give stays empty. It is never filled with a guess.
2. `MatchEngine.record` takes the match lock, works out the score, writes the ball with `seq + 1`, settles predictions if the over ended, and commits. All of that is one transaction.
3. The hub sends `ball`, then `score_update`, then `predictions_scored`.
4. Only then do the slower jobs start: an AI line, push alerts, the innings summary. If they fail, the feed does not notice.

## How a returning fan gets every missed ball

The trap is the gap between reading old balls from the database and joining the live feed. A ball bowled in that gap is lost if you read first, or arrives twice if you join first.

```mermaid
sequenceDiagram
  participant C as Fan, last saw 10
  participant H as Hub
  participant D as Database
  C->>H: connect, since=10
  H->>H: register the fan in replay mode
  H->>D: balls after 10
  Note over H: ball 13 is bowled now and waits in the fan's pending list
  D-->>H: 11, 12
  H->>C: 11, 12
  H->>C: 13, from pending
  Note over H: pending is empty, with no await since the check: go live
  H->>C: 14
```

- `UNIQUE(match_id, seq)` in the database, and `seq` never goes back, even when a match starts again.
- Each fan has a queue and a writer of their own. A phone that cannot keep up is disconnected with code 4408 and comes back with its last `seq`. Nobody else waits for it.
- If a message is lost between servers, the jump in `seq` is noticed and the missing balls are read from the database before anything newer is sent.
- Version 1.0 had this design on paper but lost balls while the replay was being sent. `test_realtime.py` now covers that case.

## Several servers

Events go through Redis pub/sub, so a fan can be on any server. The servers are identical. The one holding a short Redis lock bowls the balls, and if it dies another takes the lock. The lock lasts 5 seconds. Killing the bowling server in a test left a gap of 7.2 seconds between balls, and a clean shutdown 3.8. That is the one case where the demo misses its 3-second beat.

If Redis goes away, fans stay connected and no ball is bowled until it returns. That is deliberate: without the lock, two servers could bowl at once. Balls resumed 11 seconds after an 8 second outage, with none missing.

## The 3D scene

`frontend/src/three/recon.ts` turns one ball record into a plan: when the ball is released, where it goes, who fields it, when the batters run. It has no graphics in it, so it can be tested alone, and the flat view plays the same plan.

| Label on screen | Needs | What the scene does |
|---|---|---|
| Tracked data | Coordinates attached to the ball | Follows them exactly |
| Event-based reconstruction | Shot direction in the record | Uses it, and draws the movement between to fit |
| Estimated visualization | Neither | Chooses a plausible direction, draws it dashed with a wide fan, and lists it as estimated |

The result is never estimated. A six clears the rope, a dismissal is the one that happened, and the batters run what was scored.

The player is one mesh of about 7,300 triangles with 19 bones, posed in code. The crowd is instanced. Three.js loads only when a match is on screen. Quality starts from the device and steps down if the frame rate is low, ending at the flat view.

## Super Over

The browser is the ground and the bat. The server is the bowler and the umpire.

1. `POST /api/superover` makes a game with a secret seed. Today's over uses a seed made from the date and `SECRET_KEY`, so everyone faces the same six balls and nobody can work out tomorrow's.
2. The server sends one ball at a time: who bowls, how fast, where it will pitch, and where the nine fielders stand. The 3D scene plays it in slow motion up to the bat.
3. The browser sends the direction, ground or air, and how many milliseconds early or late the swing was. The 3D clock waits at the moment of contact until the answer arrives, which hides the trip to the server.
4. The server works out the result with `superover.swing`, a pure function: the same seed, shot and timing always score the same. The update is conditional on the number of balls already played, so two taps, two tabs or two servers can't play one ball twice.
5. `planBall`, the engine that draws real matches, draws the result too. `Stage.swap` changes what happens next without starting the ball again.

**Trade-off.** The timing comes from the browser, so it can be faked. Measuring it on the server would add each player's network delay to their reaction. For a free game a playable swing matters more than a proof.

## Stopping the AI from inventing

1. The question is matched to one of about 30 calculations. An unusual wording may be sent to a model, which can only choose from that list.
2. The calculation runs on the stored balls. Its result is the answer.
3. A model may reword it. Then every number must belong to the same player or team as before, and every name must already be in the text. If not, the plain answer is shown.
4. A question the data cannot answer is refused, and the reply says what is missing.

Commentary works the same way for one ball: a line that mentions a speed, a direction, a length or a person the record does not have is dropped.

Free plans are small, so each model has a daily budget and each job a share of it. Commentary stops at 55% so that questions still work in the evening. Six balls go in one request.

## Win probability

A logistic model on 1,134 T20 internationals between 13 leading sides. It was fitted on the earlier 907 and tested on the later 227.

| | This model | A coin flip |
|---|---|---|
| Brier score in a chase, lower is better | 0.119 | 0.248 |
| Brier score in a first innings | 0.223 | 0.25 |
| Projected total, average miss with 6 overs left | 12.7 runs | |

It knows nothing about who is playing, the pitch or the weather, and the app calls it an estimate. First-innings figures are only a little better than a coin flip.

## Data

```mermaid
erDiagram
  USERS ||--o{ PREDICTIONS : makes
  USERS ||--o{ LEADERBOARD_SCORES : earns
  USERS ||--o{ CHAT_MESSAGES : writes
  USERS ||--o{ MOMENTS : saves
  USERS ||--o{ POLL_VOTES : casts
  USERS ||--o{ FOOD_ORDERS : places
  USERS |o--o{ SUPEROVER_GAMES : "plays, guests too"
  MATCHES ||--o{ BALLS : has
  MATCHES ||--o{ PREDICTIONS : takes
  MATCHES ||--o{ INNINGS_SUMMARIES : has
  MATCHES ||--o{ PUSH_SUBSCRIPTIONS : alerts
  MATCHES { string id PK
    string mode "simulated, replay or live"
    int loop_number
    int last_seq "never goes back" }
  BALLS { string match_id
    int seq "unique with match_id"
    string batsman
    string bowler
    int runs_bat
    string detail_level "tracked, event or estimated"
    string shot_region "empty if not recorded" }
  SUPEROVER_GAMES { string id PK
    string mode "daily or ladder"
    string seed "never leaves the server"
    int ball_count "guards each update"
    string balls_json }
  PREDICTIONS { int over
    string bucket
    int points_awarded "10, 3 or 0" }
```

Alembic migrations run on start. A version 1.0 database is recognised and upgraded where it is.

## What breaks first at 100,000 fans

Tested up to 1,000 connections. The rest of this section is reasoning, not measurement.

1. **One Python process sending to every socket.** 1,000 fans took a median of 21 ms a ball on a two-core machine that was also running the clients. The work grows with the crowd, so a process should hold a few thousand and more servers should be added behind Redis.
2. **Everyone reconnecting at once** after a mobile mast fails. Clients wait a random time before retrying. Next step: serve the last few hundred balls from Redis so that these reads skip the database.
3. **`score_update` size.** It carries both scorecards. Next step: send only what changed.
4. **Chat in one room.** 100,000 people cannot read one chat. Split it into smaller rooms and send reactions as counts.
5. **Redis pub/sub** sends every event to every server. That is fine for tens of servers. Beyond that, split matches across Redis nodes.

AI is not on the list, because a line is written once per ball however many fans there are.

## Choices and their costs

- **The match page is one screen.** On a laptop the ground takes all the space that is left and everything else sits in one panel with three tabs. The cost is that commentary and win chance are not visible together.
- **Rewriting a ball changes one number, not the match.** It asks the win model about an imagined score straight after that ball. It doesn't guess what would have followed, and says so.
- **SQLite by default.** Nothing to install. One writer at a time, so use PostgreSQL for anything public that should keep its data.
- **The server sends the web app.** One container and no cross-site setup. A CDN would be faster for distant fans.
- **Plain three.js with poses in code.** Small, and fits any result exactly. It will not look like motion capture.
- **Polling live providers.** It is what free plans allow. A followed match runs behind the ground by the polling time, and the app shows it.
- **Fans can only click a ball that has been bowled.** A replayed match therefore starts part way through on a new installation, so there is something to look at.
