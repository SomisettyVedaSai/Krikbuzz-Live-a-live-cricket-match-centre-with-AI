# Data sources, licences and limits

Checked on 26 December 2026. Prices and limits change.

| Source | Used for | Cost | What it gives | What it does not |
|---|---|---|---|---|
| [Cricsheet](https://cricsheet.org) | Four bundled matches, player T20I records, the win model | Free, ODC-BY 1.0 with attribution | Who bowled to whom, runs, extras, dismissals, fielders | Shot, direction, speed, tracking. Matches involving Afghanistan are withheld, so some career totals are lower than the official ones |
| [CricketData.org](https://cricketdata.org) | Live matches | Free: 100 requests a day | Score list, and ball by ball for some matches | Shot direction, the non-striker |
| [Sportmonks](https://www.sportmonks.com/cricket-api) | Live matches | Unclear: one page describes a free plan, the pricing page starts at EUR 29 a month | Ball by ball | Shot direction |
| ESPNcricinfo RSS | World scores with no key | Free public feed | Team scores only | Everything else. Nothing is taken from their pages |

## Tracking data

Hawk-Eye style coordinates are sold to broadcasters and boards. No free source was found. The app accepts them if you have a licence: see [TRACKING_FORMAT.md](TRACKING_FORMAT.md). Until then no ball carries the tracked label, and real matches are shown as estimated visualizations.

## Adding another real match

1. Download it as JSON from Cricsheet and note its number.
2. Add the number to `REPLAYS` in `tools/build_replay_data.py` and a room to `REPLAYS` in `backend/app/providers/cricsheet.py`, with the wicketkeepers.
3. Add any new players to `backend/app/players.py`. Leave a field empty if you are not sure of it.
4. Run `python tools/build_replay_data.py <folder of Cricsheet JSON> backend/app/data`, then `pytest`. The tests play the match and compare the result.

## Adding a provider

Write a class like the ones in `backend/app/providers/`: `configured`, `live_matches` and `feed`. Return empty fields for anything the provider does not say. Add it to the list in `live.py`. Nothing else changes.
