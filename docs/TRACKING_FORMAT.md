# Tracking format

Attach measured coordinates to one ball, as the admin:

```
POST /api/matches/:id/balls/:seq/tracking
```

```json
{
  "source": "Name of the licensed provider",
  "ball": [[0.0, 0.35, 2.15, -8.9], [0.42, 0.12, 0.05, 3.1], [0.58, 0.05, 0.74, 8.8]],
  "players": {}
}
```

- `ball` is a list of `[t, x, y, z]`, with `t` rising. Three points or more, up to 2,000.
- `t` is in seconds from the moment of release. Distances are in metres.
- The origin is the middle of the pitch on the ground. `z` runs from the bowler to the batter, so the batter's stumps are at `z = 10.06` and the bowler's at `-10.06`. `y` is up.
- `x` is positive toward a right-hander's off side. That is the left of the screen when watching from behind the bowler.
- `players` is stored for later use. The scene does not read it yet.

The label changes to "Tracked data" for that ball only, and every fan watching gets the update. Only send coordinates that were measured. The label is a promise.
