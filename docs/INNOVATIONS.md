# What is new here

These are ideas put together for this project. No claim is made that nobody has ever built anything similar. "Effort" is a rough size for one developer.

## 1. The known and guessed list

- **Problem.** 3D replays look like evidence. A fan cannot tell a measured ball path from an artist's guess.
- **What it does.** Every ball carries one of three labels and two lists: what is on record, and what was estimated for the scene. Estimated paths are dashed and spread into a fan.
- **How.** The reconstruction engine records the origin of each value as it uses it. The label cannot be set by hand, and tracked data needs real coordinates.
- **Data.** Any ball-by-ball source. **Effort.** Medium.
- **Different because** broadcast graphics and score apps rarely say how much of a picture is measured.

## 2. The time machine

- **Problem.** "What was the score when Kohli got out?" means scrolling a feed and doing sums.
- **What it does.** Choose any ball, and the whole match goes back to it: scorecard, charts, win chance and 3D.
- **How.** Everything is computed from the stored balls, so `?at=<seq>` runs the same code on fewer of them. Nothing extra is stored.
- **Data.** The ball record. **Effort.** Small, because of the single record.
- **Different because** it is the full match state, not a highlight clip.

## 3. The catch-up reel

- **Problem.** A fan back from a tunnel sees a new score and no story.
- **What it does.** "You missed 14 balls. 2 wickets, 1 six." One press plays the big moments in 3D.
- **How.** Reconnecting already returns every missed ball in order. The reel picks the ones that mattered and hands them to the 3D stage.
- **Data.** The missed balls. **Effort.** Small.
- **Different because** it is made for each person, from the exact gap they had, with no video rights needed.

## 4. Bots with their strategies printed

- **Problem.** An empty leaderboard is dull, and a fake one is dishonest.
- **What it does.** Three bots play every over: one always picks 6 to 10, one always 11 or more, one follows the run model. Their rules are written beside their names, and they can be hidden.
- **How.** They use the same prediction table, locks and scoring as fans.
- **Data.** None extra. **Effort.** Small.
- **Different because** it asks a real question: can you beat "always say 6 to 10"?

## 5. What if the next over goes like this?

- **Problem.** Win percentages arrive as facts from nowhere.
- **What it does.** Move two sliders, runs and wickets, and see how the chance would change. Labelled as something that has not happened.
- **How.** The same model that draws the live chart, run on an imagined score. Its test error is printed under the chart.
- **Data.** 1,134 past matches. **Effort.** Small once the model exists.
- **Different because** a fan can test the model, not only read it.

## 6. A link to one ball

- **Problem.** Sharing a moment means a screenshot or a pirated clip.
- **What it does.** Every ball has an address. Open it and the 3D replay plays with the scorecard as it stood. It can also be saved as a picture.
- **How.** `/m/<match>?ball=<seq>`, using the time machine.
- **Data.** The ball record. **Effort.** Small.
- **Different because** the replay is rebuilt from about a kilobyte of data.
- **Limit.** Demo matches keep their last six runs, so an old demo link stops working.

## 7. Evidence you can watch

- **Problem.** An AI answer about sport is hard to check.
- **What it does.** Answers list the figures behind them, and a figure that comes from one ball has a Watch button.
- **How.** Calculations return their evidence with sequence numbers.
- **Data.** The ball record. **Effort.** Medium.
- **Different because** the proof is the moment itself.

## 8. Super Over, on the ground you were just watching

- **Problem.** Between balls there is nothing to do, and a score app gives nobody a reason to come back tomorrow.
- **What it does.** You bat six balls against the server's bowler. The field on the map is the field in the 3D view. Today's over is the same for everyone, so a result is worth sharing.
- **How.** It reuses the reconstruction engine. A real ball starts from a record and is drawn. Here you make the record.
- **Data.** None. Bowlers are invented. **Effort.** Medium.
- **Different because** it is not a separate mini-game: the same players, cameras and ball physics replay Kohli and then bowl to you.

## 9. What one ball was worth

- **Problem.** Everyone argues about the ball that lost the match. Nobody can say what it cost.
- **What it does.** On any ball, choose another result and see how much win chance the real one was worth.
- **How.** The win model is asked about the score after that ball, as it was and as imagined.
- **Data.** The ball record and 1,134 past matches. **Effort.** Small.
- **Different because** it works on every ball of a match, not on a chosen highlight, and says that it is imagined.

## 10. A match story that proves itself

- **Problem.** A scorecard is complete and tells you nothing about how it felt.
- **What it does.** A few full-screen cards: best knock, biggest partnership, best spell, the ball that swung it. Each opens its moment in 3D.
- **How.** Picked from the stored balls when you open it. No AI writes any of it.
- **Data.** The ball record. **Effort.** Small.
- **Different because** each claim is one press from the ball behind it.
