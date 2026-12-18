# The countdown bar takes our own prompt, counts by itself, and does not close at zero

**The fact.** The game's countdown bar (`Script.CountdownTimerBar`, `sui.SUI_COUNTDOWNTIMER`) can be opened
from a script with a prompt that is our own text, with nothing stored on the character:

```java
int pid = createSUIPage(sui.SUI_COUNTDOWNTIMER, self, self, "noHandler");
setSUIProperty(pid, sui.COUNTDOWNTIMER_PROMPT, sui.PROP_TEXT, text);
setSUIProperty(pid, sui.THIS, sui.COUNTDOWNTIMER_TIMEVALUE, elapsed + "," + seconds);
showSUIPage(pid);
```

What the client does with it:

- **The prompt is drawn as written, followed by a colon and the seconds left**: "Reach the crashed shuttle
  before the Imperials do: 24". The number is plain seconds, also for an hour ("… : 1773"), never minutes.
- **It counts by itself**: no update from the server is needed. The bar empties as the time goes.
- **`elapsed` works**: `1800,3600` opens a bar that is half empty and counts from 1800.
- **A title set with `sui.CTRL_TITLE` is not drawn**: the bar has no title.
- **It does not close at zero.** It stays on the screen, empty, reading "… : 0", until the server closes it
  (`forceCloseSUIPage(pid)`), which takes it away at once.
- **A second bar is drawn over the first**, in the same place; the first goes on counting under it and shows
  again when the second is closed. A script that shows one keeps its page id and closes it before it opens
  another.
- The bar sits at the top of the screen's middle, has no frame and no close button that was seen.

**How it was found.** A spike for #396 on a test stack (2026-12-18), through `eval` on a test character with a
game client looking: bars of 30 seconds, of 600 seconds, and of 3600 seconds with 1800 elapsed, with pictures of
each (on the issue). The constants are in `dsrc/script/library/sui.java:58-67`.

*Not seen*: the bar across a planet change or a logout, the game's own short bar (a holocron's three seconds)
while ours is open, and a prompt longer than the bar is wide.

**What it means for us.** A countdown the game master shows needs no ticking from the service and no client
string. The service must close it itself when the time is over, and at once when the step or phase ends early.
Because the number is seconds, an hour reads "3600": a prompt should say what the number is ("seconds until the
convoy leaves"), or the bar should be kept to the last minutes. The design is decision D6 of
[domain.md](../design/domain.md).
