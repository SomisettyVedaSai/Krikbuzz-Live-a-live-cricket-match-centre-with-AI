# Presenting it

## In one breath

"Cricket apps tell you the score. Krikbuzz Live rebuilds the ball. One record of each delivery drives the score, the 3D replay, the charts and the AI, so they always agree. And when the app is guessing, it says so."

## A five-minute walk-through

Before you start: sign in as the admin, open the front page in one tab and `demo` in another. Play one Super Over first, so that you know the timing. Have a phone ready on the same address.

1. **Home, 20 seconds.** "This is a real match, India against New Zealand in Rajkot, November 2017. Every ball comes from open data."
2. **Kohli against Boult, 60 seconds.** Press **Watch Kohli face Boult**. If the replay hasn't reached him yet the button names another moment, which works just as well. Change the camera to the batter's eyes, then slow it to a quarter. Press the label at the top left. "The batter, the bowler and the four are on record. The direction isn't, so the path is dashed and the panel says it is estimated."
3. **What it was worth, 20 seconds.** Under **This ball** press "What if this ball had gone differently?" and choose Wicket.
4. **Time machine, 20 seconds.** Open Scorecard while still on that ball. "This is the scorecard as it stood then."
5. **Ask, 40 seconds.** "How did Kohli do against Boult?" then "What is the weather in Rajkot?" Show the evidence, and the refusal.
6. **Live, 50 seconds.** Switch to `demo` on laptop and phone side by side. In Match controls press **Six**. Both screens get it together.
7. **Lose the network, 40 seconds.** Airplane mode on the phone, wait for a few balls, then back on. "It sent its last ball number and got the rest, in order."
8. **Super Over, 40 seconds.** Hand the judge the phone. "Red dots are fielders. Find a gap." This is the part they will remember.
9. **Close, 10 seconds.** "One thousand connections tested, every ball, in order, nobody missed one."

If you show Stadium Eats, say first that it is a demo.

## Questions you should expect

**How does a reconnecting fan get missed balls?**
The phone sends the last sequence number it saw. The server puts it in replay mode first, so new balls wait in a list. It sends the stored balls after that number, then the waiting ones, and goes live only when the list is empty. Reading first would lose a ball; joining first would repeat one.

**How do you stop the AI inventing statistics?**
It never supplies one. A question picks a calculation, the calculation runs on stored balls, and AI may only reword the result. Then each number must still belong to the same player. If the check fails, you see the plain answer.

**What breaks first at 100,000 fans?**
One process writing to that many sockets. I tested 1,000, not 100,000. The next step is more servers behind Redis, then serving catch-up from memory, then sending smaller score updates.

**Is the 3D real?**
The result is. For these matches the direction isn't recorded, so the movement is estimated and labelled. Give it tracking coordinates and it follows them exactly.

**Why not use the players' faces?**
I don't have the rights. The figure is generic and the app says so.

**Why does the 2017 match say "Estimated" and the demo "Event-based"?**
The simulator records a shot direction for every ball it invents. The real archive doesn't record one.

**What happens if a server dies?**
Its fans reconnect to the other one, which takes over the bowling once a five-second lock runs out.

**How accurate is the win chance?**
In chases its error score is 0.119, where a coin flip gets 0.248, on 227 matches it hadn't seen. In first innings it is only a little better than a coin flip. It doesn't know the players or the pitch.

**Is it live?**
The demo is always on. World scores are live. Following a real match ball by ball needs a free data key and runs a couple of minutes behind, because free plans limit how often you may ask.

**Can someone cheat at Super Over?**
Yes, by sending a perfect time. The server decides the result, but how early or late the swing was is measured in the browser. If the server measured it, a slow network would count as a slow batter.

**Which parts did AI write?**
Answer this truthfully. The README has a log.

## Know these files

You will be asked to open code. These carry the most:
`backend/app/engine.py`, `backend/app/hub.py`, `backend/app/routers/predictions.py`, `backend/app/analyst.py`, `backend/app/grounding.py`, `frontend/src/three/recon.ts`. Then `backend/app/superover.py`, because someone will ask how the game decides.
