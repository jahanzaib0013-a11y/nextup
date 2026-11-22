# Watch-Together Sync: Research Notes

This document synthesizes primary-source research (RFCs, W3C/WHATWG specs, vendor
docs, and real open-source source code) to ground decisions about NextUp's
"watch together" sync logic. It is written against the *current* implementation:

- `src/hooks/useRoomAbly.ts` — subscribes to Ably channel `room:{roomId}`,
  event `playback:update`, and uses `message.timestamp` (Ably's own
  server-side epoch ms) directly as `serverTimestamp`.
- `app/(dashboard)/rooms/[id]/page.tsx` — member-side correction logic in the
  `onPlaybackUpdate` callback passed to `useRoomAbly` (roughly lines 321-457),
  and the creator-side broadcast loop `scheduleSync` (roughly lines 700-780).
- `src/constants/rooms/sync.constants.ts` — `SYNC_THRESHOLDS`, `SYNC_INTERVALS`,
  `PLAYBACK_RATE` constants (the latter is currently unused — `page.tsx`
  hardcodes its own tiered rates).

No clock-offset/NTP-style mechanism currently exists (it was deleted after it
mixed `performance.now()` with `Date.now()`); the member side instead takes a
single one-shot latency estimate (`Date.now() - data.serverTimestamp`) per
message.

---

## 1. Clock synchronization between client and server

### The classical NTP algorithm (RFC 5905)

RFC 5905 ("Network Time Protocol Version 4") defines the on-wire protocol
using **four timestamps, `T1`–`T4`** (not `t0`–`t3`) — a client→server→client
round trip:

- `T1` ("org", origin) — time the request left the client.
- `T2` ("rec", receive) — time the request arrived at the server.
- `T3` ("xmt", transmit) — time the reply left the server.
- `T4` ("dst", destination) — time the reply arrived back at the client.

From these, RFC 5905 §8 (the "on-wire protocol") gives the offset `θ` and
round-trip delay `δ`:

```
θ = ½ · [(T2 − T1) + (T3 − T4)]
δ = (T4 − T1) − (T3 − T2)
```
(https://www.rfc-editor.org/rfc/rfc5905)

This is exactly the "offset = ((t1-t0)+(t2-t3))/2" formula referenced in the
task, just with RFC-native variable names. The key structural point: it
requires **two independent timestamps from each side** — the client needs to
know both when *it* sent the request (`T1`) and when the server's reply
*arrived back* (`T4`), and the server needs to report both when it *received*
(`T2`) and when it *sent* (`T3`). Offset cancels out network delay under the
assumption that the forward and return legs take roughly the same time;
round-trip delay `δ` is a measure of how much that symmetry assumption could
be off, and NTP uses it to weight/discard noisy samples.

### Cristian's algorithm (simpler primer)

Cristian's algorithm is the degenerate single-round-trip case: client records
send time `T0`, receive time `T1`, asks the server for its current time
`T_server`, and sets `T_client = T_server + (T1 − T0)/2`, with an uncertainty
bound of `±(T1 − T0)/2` (https://en.wikipedia.org/wiki/Cristian%27s_algorithm,
https://people.cs.rutgers.edu/pxk/417/notes/clocks.html). It assumes symmetric
delay and that the *shortest* observed round trip gives the best estimate —
practically, Cristian suggested taking the minimum RTT over several
request/response pairs to minimize the offset error. This is the same
assumption NTP's `θ` formula rests on, just without separating `T2`/`T3` (i.e.
assumes server "receive" and "transmit" happen instantaneously at the same
instant).

### Why NextUp's current one-shot latency estimate is structurally *not* this

NextUp's member-side code does:

```ts
const latency = data.serverTimestamp ? now - data.serverTimestamp : 0; // now = Date.now()
```

This is **not Cristian's or NTP's formula** — it is only `T4 − T3` (client
receive time minus server send time), with no `T1`/`T2` at all, because the
client never sends anything the server echoes back. It implicitly assumes
one-way network delay equals this difference, i.e. it folds "time since the
server published the message" and "network transit time" into a single
number and calls it "latency." That's a reasonable approximation for a
server→client broadcast channel (there is no request/response round trip to
measure here — Ably's relay is push-only), but it has no round-trip
measurement to sanity-check itself against, and every message's "latency" is
an independent, un-smoothed sample. See the "Recommendations" section below
for whether an EWMA would help given this constraint.

### The monotonic-vs-wall-clock bug class

`performance.now()` returns a monotonic, high-resolution timestamp relative to
*navigation start* (`performance.timeOrigin`), not relative to the Unix
epoch, and its zero-point is **per page load / per machine** — it is not
comparable across different clients or against a server-origin timestamp
(https://developer.mozilla.org/en-US/docs/Web/API/Performance/now,
https://w3c.github.io/hr-time/#dfn-time-origin). `Date.now()` is wall-clock
epoch milliseconds, adjustable by NTP/OS clock sync, comparable across
machines. The documented deleted bug in this codebase (see comment at
`page.tsx` ~lines 682-689) is precisely this: a local-only throttle correctly
used `performance.now()` deltas, but a timestamp meant to be compared later
against `serverTimestamp` (Ably epoch ms) was also captured with
`performance.now()`, producing a meaningless diff between two incompatible
clocks. The fix recorded both with `Date.now()`. General rule drawn from the
spec language: use `performance.now()` only for *durations within the same
page's lifetime* (frame timing, animation deltas); use `Date.now()` for
anything that will be compared against another machine's clock or against a
value that crosses a network boundary.

---

## 2. Buffering/stall detection vs. "merely behind"

### HTML5 media element events (WHATWG HTML spec)

The spec (https://html.spec.whatwg.org/multipage/media.html) defines distinct,
non-overlapping triggers:

- **`waiting`** fires when the element was *potentially playing* and its
  `readyState` drops from `HAVE_FUTURE_DATA`-or-above down to
  `HAVE_CURRENT_DATA`-or-below — i.e., playback itself has run out of decoded
  data to show right now. Spec wording: "If the media element was potentially
  playing before its `readyState` attribute changed to a value lower than
  `HAVE_FUTURE_DATA` ... the user agent must queue a media element task ... to
  fire an event named `waiting`."
- **`canplay`** fires on the reverse transition — `readyState` climbing from
  `HAVE_CURRENT_DATA`-or-below up to `HAVE_FUTURE_DATA` — i.e. enough data is
  buffered again to resume.
- **`stalled`** is a *network*-level signal, independent of playback state:
  "if ... the user agent has not received any data for one approximately
  200ms and is still not <halted> ... [after] the media element stall
  timeout, the user agent must ... fire an event named `stalled`." It can fire
  even while nothing is visibly wrong yet; it describes the fetch stream
  going quiet, not playback freezing.
- **`seeking`**/**`seeked`** bracket an explicit seek operation and are fired
  regardless of buffering state.

MDN's summaries agree and add the practical framing: `waiting` = "playback has
stopped because of a temporary lack of data"
(https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/waiting_event);
`stalled` = "the user agent is trying to fetch media data, but data is
unexpectedly not forthcoming"
(https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/stalled_event).
The practical distinction for a sync engine: `stalled`/`waiting` mean *do not
correct drift right now, the player cannot catch up no matter what rate you
ask for* — the viewer isn't "behind," they're *frozen*. A `seeking` event
means *ignore drift measurements until `seeked` fires*, since `currentTime`
is in flux and not representative.

### YouTube IFrame Player API

`YT.PlayerState` enumerates exactly the five states referenced in the task
(https://developers.google.com/youtube/iframe_api_reference):

| State | Code | Constant |
|---|---|---|
| unstarted | -1 | — |
| ended | 0 | `YT.PlayerState.ENDED` |
| playing | 1 | `YT.PlayerState.PLAYING` |
| paused | 2 | `YT.PlayerState.PAUSED` |
| buffering | 3 | `YT.PlayerState.BUFFERING` |
| video cued | 5 | `YT.PlayerState.CUED` |

`onStateChange` fires on every transition; the player will self-report
`BUFFERING` (3) whenever the underlying `<video>`/MSE pipeline is doing the
HTML5-level equivalent of `waiting`, and will transition back to `PLAYING`
(1) once it has recovered — this is the IFrame API's coarse proxy for the
HTML5 `waiting`→`canplay` pair, since the IFrame API does not expose raw
`<video>` element events at all (it's cross-origin, sandboxed in YouTube's own
iframe). NextUp's code already reads this constant
(`PlayerState.BUFFERING`) at the player-state-sync guard around line 415, but
only to avoid forcing `playVideo()` while buffering — it does nothing else
with the signal (no suppression of the drift/rate-correction branches above
it, no "catch up once buffering ends" behavior). See Recommendations.

---

## 3. Reconnection and catch-up strategies

### Page Visibility API

The Page Visibility spec/MDN define `document.visibilityState` (`"visible"`
or `"hidden"`) and the `visibilitychange` event fired on the `Document`
whenever a tab is backgrounded/foregrounded, window minimized, or fully
obscured (https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API).
Two second-order facts matter for a sync app:
1. Browsers independently throttle/suspend `requestAnimationFrame` callbacks
   and budget-throttle `setTimeout` in hidden tabs — meaning NextUp's
   creator-side `requestAnimationFrame`-driven `scheduleSync` loop will simply
   stop ticking (or tick far less often) while that tab is backgrounded, and
   a member's `MEMBER_CHECK`/`setTimeout`-based corrections will likewise be
   delayed — independent of anything Ably does.
2. The recommended pattern is to snapshot state on `hidden` and explicitly
   resume/re-check on `visible`, rather than assume background execution
   continued normally.

### Ably's own reconnection and recovery semantics

Ably's connection states and their behavior (https://ably.com/docs/connect/states):

| State | Meaning | Retry cadence |
|---|---|---|
| `connecting` | attempt in progress | — |
| `connected` | active | — |
| `disconnected` | transient drop | retries ~every 15s |
| `suspended` | no connection for 2+ minutes | retries every 30s |
| `failed` | unrecoverable (bad key/token) | no auto-retry |

Two distinct recovery mechanisms, both documented by Ably:
- **Resume** (automatic): if the client reconnects within Ably's **~2 minute**
  state-retention window, all existing channel subscriptions and listeners
  stay attached and any backlog is delivered transparently — "the developer
  does not need to do anything to trigger this behaviour"
  (https://ably.com/docs/platform/architecture/connection-recovery,
  https://ably.com/docs/connect/states).
- **Discontinuity** (beyond 2 minutes, or a hard page reload without a
  recovery key): the channel reattaches with `resumed: false`; Ably explicitly
  does **not** replay missed messages in this case. The documented pattern is
  to listen for the `attached` event, check its `resumed` flag, and if false,
  pull the gap from the **History API**
  (https://ably.com/docs/pub-sub/guides/handling-discontinuity,
  https://ably.com/docs/storage-history/history). History pagination can
  return up to 1000 messages per call; the `rewind` channel option can also
  attach "N seconds/messages in the past" (max 100 messages) for a cheap
  catch-up on initial attach (https://ably.com/docs/channels/options/rewind).

For NextUp specifically: because the server already persists the latest
playback state in the DB (per `updatePlaybackState`/`/api/rooms/{id}/playback`),
a full Ably history replay is almost certainly unnecessary — the "catch-up"
after any gap (whether Ably-level discontinuity or just a backgrounded tab)
is simpler than generic Ably-history use cases: **re-fetch current room state
from the existing REST endpoint and force one correction pass**, rather than
replaying historical `playback:update` events. This matters because
`playback:update` messages are periodic snapshots, not an append-only event
log that needs replaying in order — the latest one fully supersedes all
older ones.

### Comparable systems: Socket.IO / Pusher

Socket.IO's client has built-in exponential-style reconnection with jitter,
documented defaults (https://socket.io/docs/v4/client-options/):
`reconnectionDelay: 1000`, `reconnectionDelayMax: 5000`,
`randomizationFactor: 0.5`, `reconnectionAttempts: Infinity`. Pusher Channels'
JS client exposes a `connection.state`/`state_change` event pattern and
handles reconnection and transport fallback internally, recommending apps use
the state-change signal to know when to re-fetch anything that might have been
missed while disconnected (https://pusher.com/docs/channels/using_channels/connection/).
Ably's own fixed 15s/30s retry cadence (not exponential) is a deliberate
design choice documented on the same states page above — unlike Socket.IO,
Ably does not escalate the delay, it just distinguishes "recently dropped"
(15s) from "long gone" (30s).

---

## 4. Playback-rate nudging vs. hard seeks — real thresholds from open source

### Syncplay (read directly from `syncplay/constants.py` and `syncplay/client.py`,
https://github.com/Syncplay/syncplay)

Syncplay is a mature, widely-used desktop watch-party tool (works with
mpv/VLC/MPC-HC). Its actual shipped constants
(`syncplay/constants.py`, fetched directly from the repo):

```python
SEEK_THRESHOLD = 1                       # diff beyond which a time jump is treated as a manual seek
SLOWDOWN_RATE = 0.95                     # the ONE slowdown rate Syncplay ever uses (binary on/off, not tiered)
DEFAULT_SLOWDOWN_KICKIN_THRESHOLD = 1.5  # seconds of drift before slowdown engages
MINIMUM_SLOWDOWN_THRESHOLD = 1.3
SLOWDOWN_RESET_THRESHOLD = 0.1           # drift must fall below THIS before reverting to 1.0x
DEFAULT_REWIND_THRESHOLD = 4             # seconds ahead of the group before a hard seek backward
MINIMUM_REWIND_THRESHOLD = 3
DEFAULT_FASTFORWARD_THRESHOLD = 5        # seconds behind before a hard seek forward
MINIMUM_FASTFORWARD_THRESHOLD = 4
FASTFORWARD_BEHIND_THRESHOLD = 1.75      # drift must additionally persist before FF triggers (debounce, see §5)
FASTFORWARD_RESET_THRESHOLD = 3.0
DIFFERENT_DURATION_THRESHOLD = 2.5
```

Key structural fact, from `client.py`'s `_slowDownToCoverTimeDifference`:
Syncplay's "soft correction" is **binary**, not tiered — there is exactly one
slowdown rate (`0.95`), applied or removed, never a ladder of rates. It only
*slows down* a client that is ahead; it never speeds a client up via rate
(being *behind* escalates straight to a hard seek, via the separate
fast-forward path, after a debounce — see §5). Hard-seek thresholds (4–5s) are
noticeably **higher** than NextUp's `HARD_SYNC = 2.5s`, and the one rate-based
correction threshold (1.3–1.5s) is far higher than NextUp's first tier
(triggered at just `0.1s`, i.e. 13–15x more sensitive).

### howardchung/watchparty (read directly from `src/components/App/App.tsx`,
https://github.com/howardchung/watchparty)

Watchparty (a popular open-source React/Socket.io watch-party app) takes a
third approach — **continuous, delta-proportional rate**, computed from a
`REC:tsMap` broadcast (every client reports its own `currentTime` once a
second via `CMD:ts`, server fans out the full `clientId → time` map):

```ts
const leader = this.getLeaderTime();
const delta = leader - data[clientId];
let pbr = 1;
if (delta > 0.5) {
  pbr += Number((delta / 10).toFixed(2)); // +0.01x per 100ms of drift
  pbr = Math.min(pbr, 1.1);               // hard cap
}
if (this.Player().getPlaybackRate() !== pbr) {
  this.Player().setPlaybackRate(pbr);
}
```

Threshold to engage: `0.5s` drift. Rate scales *linearly* with the measured
delta rather than jumping between fixed tiers, capped at `1.1x` — notably
**lower** than any of NextUp's rate tiers (1.02x/1.1x/1.25x), and the cadence
(1 Hz, matching the `CMD:ts` broadcast) is slower than NextUp's per-frame
(`requestAnimationFrame`) correction attempts.

### Cross-check against NextUp's current values

| System | Soft-correction entry | Rate(s) used | Hard-seek entry |
|---|---|---|---|
| Syncplay | 1.3–1.5s | 0.95x only (binary) | 4–5s |
| watchparty | 0.5s | 1.0x–1.1x (continuous, proportional) | not rate-limited — leader drives seeks directly on pause/seek events |
| **NextUp (current)** | **0.1s** | **1.01x–1.25x (4 discrete tiers)** | **2.5s** |

NextUp is **far more aggressive at the low end** than either reference
project — correcting at 0.1s of drift is below what either Syncplay (1.3s+)
or watchparty (0.5s) consider worth acting on, and NextUp's top rate (1.25x)
is more aggressive than watchparty's cap (1.1x) though milder than visibly
jarring. NextUp's hard-seek threshold (2.5s) sits *between* watchparty's
effectively-immediate correction and Syncplay's 4-5s, which is reasonable,
but is notably *higher* than the point where the IDMS literature below finds
perceptible quality-of-experience loss (~750ms, see §6/academic note) — i.e.
NextUp is willing to tolerate visible desync for a while using rate-nudging
before giving up and seeking, which is defensible (seeks are visually
jarring) but worth being deliberate about.

---

## 5. Avoiding thrashing/oscillation (hysteresis, debounce, dead zones)

Both reference implementations bake in explicit anti-oscillation patterns —
this is not a theoretical concern, it's something production sync-play tools
had to solve:

**Syncplay's hysteresis band** (`client.py`, `_slowDownToCoverTimeDifference`):
entry threshold and exit threshold are *different numbers* —

```python
if self._config['slowdownThreshold'] < diff and not self._speedChanged:
    self._player.setSpeed(constants.SLOWDOWN_RATE)   # enter at ~1.5s
    self._speedChanged = True
elif self._speedChanged and diff < constants.SLOWDOWN_RESET_THRESHOLD:
    self._player.setSpeed(1.00)                       # exit only below 0.1s
    self._speedChanged = False
```

This is a textbook Schmitt-trigger/dead-zone: once correction starts, it
holds until drift falls almost all the way to zero (0.1s), rather than
toggling the instant drift dips below the 1.5s entry threshold. Without this,
a drift value oscillating around 1.5s (e.g. 1.49/1.51/1.49s) would otherwise
flip the playback rate on and off every tick.

**Syncplay's debounce/hold-off on fast-forward** (`client.py`,
`_changePlayerStateAccordingToGlobalState`): being "behind" must *persist*
before a hard forward-seek fires —

```python
if diff < (constants.FASTFORWARD_BEHIND_THRESHOLD * -1) and not doSeek:
    if self.behindFirstDetected is None:
        self.behindFirstDetected = time.time()
    else:
        durationBehind = time.time() - self.behindFirstDetected
        if durationBehind > (fastforwardThreshold - FASTFORWARD_BEHIND_THRESHOLD) \
           and diff < -fastforwardThreshold:
            # only now actually seek
```

A single transient spike in measured drift (e.g. one slow network tick) does
not trigger a correction — the condition has to be true continuously for a
window before Syncplay acts. `behindFirstDetected` is reset to `None` the
instant the condition stops holding, so it's a simple "sustained for N
seconds" debounce, not a counter/EWMA.

**General control-theory framing**: this is the standard "dead
zone + hysteresis" pattern used to prevent a bang-bang controller from
chattering near its switching threshold — define separate "enter" and "exit"
setpoints (or, equivalently, a dead zone around the setpoint that the signal
must fully clear before the controller re-engages in the other direction).
NextUp's current logic has **no such band**: the same threshold values
(`SOFT_SYNC = 0.15`, the hardcoded `0.1/0.5/1.5`) are used to both enter and
exit every tier, every poll — making it structurally the kind of
implementation Syncplay's own hysteresis logic exists specifically to avoid.
Combined with the fact that `setTimeout`-held rate adjustments
(`setTimeout(() => setPlaybackRate(1.0), duration)`) run independently of the
next drift re-check (`MEMBER_CHECK` tick / next `playback:update`), two
overlapping corrections can plausibly stomp on each other's rate resets.

---

## 6. Adapting correction aggressiveness to network conditions

### Exponential backoff with jitter (AWS Architecture Blog, primary source)

AWS's own post (https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/)
and its companion simulator code (https://github.com/aws-samples/aws-arch-backoff-simulator,
`src/backoff_simulator.py`, fetched directly) define the exact variants:

```python
def expo(n):             return min(cap, base * 2**n)
# No jitter:
sleep = expo(n)
# Equal jitter:
v = expo(n); sleep = v/2 + random.uniform(0, v/2)
# Full jitter:
v = expo(n); sleep = random.uniform(0, v)
# Decorrelated jitter:
sleep = min(cap, random.uniform(base, sleep_prev * 3))
```

AWS's simulations found plain (no-jitter) exponential backoff was "the clear
loser" under contention, Equal Jitter did more total work and took longer
than Full Jitter, and Full Jitter vs. Decorrelated Jitter was a closer call
(Full did less total work, Decorrelated finished slightly faster) — AWS's
practical conclusion is that *some* form of jittered backoff "should be
considered a standard approach for remote clients," with Full Jitter as the
safe default. This matters directly for any reconnect logic NextUp adds on
top of Ably: Ably's SDK already retries on fixed 15s/30s intervals (see §3)
so NextUp doesn't need to reimplement backoff for the *transport* layer, but
if NextUp adds its own retry logic around, e.g., the one-time `/ably-token`
fetch in `useRoomAbly.ts`'s `authCallback`, that fetch currently has **no**
retry/backoff at all — a transient 500 there permanently fails the
connection attempt until the component remounts.

### Latency/jitter as an existing, unused signal

NextUp already computes a fresh one-way latency estimate
(`Date.now() - data.serverTimestamp`) on *every* `playback:update` message —
this is effectively free jitter data that is currently discarded after each
use. Variance in that series across consecutive messages is a direct signal
of current network jitter for that specific client, without needing any new
round-trip measurement. See Recommendations for how to use it.

### Academic grounding: Inter-Destination Media Synchronization (IDMS)

IDMS is the formal academic term for exactly NextUp's problem — keeping
geographically distributed receivers' playout in sync
(https://doi.org/10.1007/s00530-012-0278-9, Montagud et al., "Inter-destination
multimedia synchronization: schemes, use cases and standardization," *Multimedia
Systems*, 2012). Two directly relevant, independently-run **human-subjects**
studies give concrete tolerance numbers:

- Geerts, Vaishnavi, Mekuria, van Deventer, César, **"Are We in Sync?
  Synchronization Requirements for Watching Online Video Together,"** ACM
  CHI 2011 (pp. 311–314) — a 36-participant study measuring how noticeable
  and annoying playback desync is for people watching together while voice-
  or text-chatting; found voice-chat users notice/mind desync sooner and feel
  more "togetherness" when sync is tight (https://ir.cwi.nl/pub/17852).
- Rainer, Petscharnig, Timmerer, Hellwagner, **"Is One Second Enough?
  Evaluating QoE for Inter-Destination Multimedia Synchronization Using Human
  Computation"** (QoMEX-adjacent crowdsourced study) — used a reaction-game
  task to crowdsource a QoE threshold for IDMS, testing 400ms/750ms/1500ms
  asynchrony. Found a **significant QoE drop at 750ms**, with 400–750ms being
  the ambiguous boundary, and concluded "one second is clearly not enough" of
  a sync tolerance (secondary report of the slide deck located via
  https://de.slideshare.net/christian.timmerer/is-one-second-enough-evaluating-qoe-for-interdestination-multimedia-synchronizaon-using-human-computaon).

Takeaway for thresholds: the human-perceptible "this feels wrong" boundary in
the literature clusters well **under 1 second** (~400-750ms), which is
*tighter* than NextUp's `HARD_SYNC = 2.5s` hard-seek threshold but *looser*
than NextUp's `SOFT_SYNC = 0.15s`/`0.1s` soft-correction entry points. In
other words: NextUp starts nudging far earlier than users would even notice,
but tolerates far more visible desync than users find acceptable before it
finally forces a hard seek. The gap between "starts correcting" (0.1s) and
"gives up and seeks" (2.5s) is wide enough that, during that whole window, a
user could be experiencing the literature's "annoying" level of desync
(750ms+) while NextUp is still only doing a mild 1.1x/0.9x nudge.

---

## Recommendations for this codebase

### 1. Is the one-shot per-message latency estimate sufficient, or should it be a smoothed/EWMA offset?

The current estimate (`Date.now() - data.serverTimestamp`, computed fresh in
`onPlaybackUpdate` at `page.tsx` ~line 338) is a legitimate one-way delay
proxy, but it's a single noisy sample per message, with no persistence
across messages. **An EWMA would help smooth out jitter** in the derived
`targetTime`/`drift` values, but there is a real limitation worth being
honest about: because the client never gets a timestamp echoed back that it
itself sent (Ably is push-only here — the client doesn't publish; the
*server* publishes on `playback:update`, so there's no `T1`/`T4` round trip
available to the client at all), NextUp **cannot implement real NTP/Cristian
offset correction** on the member side as currently architected. The best
achievable improvement is: keep treating each message's
`now - serverTimestamp` as a one-way-delay sample, but maintain an EWMA of
that sample (e.g. `smoothedLatency = α · latency + (1-α) · smoothedLatency`,
α≈0.2) in a ref alongside `latestPlaybackDataRef`, and use the smoothed value
for `targetTime` instead of the raw per-message value. This damps the effect
of one slow/fast message without requiring any new round-trip protocol. If
genuinely tighter clock-offset correction is wanted later, the creator's
client *does* have a round trip available (it POSTs to `/api/rooms/{id}/playback`
and gets a response) — that endpoint could echo back the server's receive
timestamp, letting the *creator's* client measure (and log/report) true
one-way delay the way NTP does, even though members still can't.

### 2. Are the current thresholds (2.5s/0.15s/0.05s) and rates (1.02-1.25x) in line with production/open-source practice?

Not closely. Concretely, from §4's table:
- NextUp's soft-correction **entry point (0.1-0.15s)** is 10-15x more
  sensitive than Syncplay's (1.3-1.5s) and 3-5x more sensitive than
  watchparty's (0.5s). Given the IDMS literature's own perceptibility floor
  is ~400-750ms, correcting at 0.1s is reacting to drift far below what any
  human would notice — this mostly just burns rate-adjustment cycles and risks
  the oscillation issue in §5, without a user-experience payoff.
- NextUp's **hard-seek threshold (2.5s)** is reasonable — between
  watchparty's effectively-zero tolerance (it re-seeks on any leader
  pause/seek event rather than tolerating drift) and Syncplay's 4-5s — but
  it is a *single* number with no corroborating sustained-duration check (see
  §5/Syncplay's `behindFirstDetected` debounce), so a single noisy/outlier
  latency sample can trigger an unnecessary seek.
- NextUp's **top rate (1.25x)** is more aggressive than watchparty's hard cap
  of **1.1x** but less than it sounds in absolute terms; Syncplay doesn't rate-
  adjust at all above ~1.5x drift, it seeks. A reasonable middle path,
  informed by both: keep a rate ladder but cap it lower (around 1.1-1.15x,
  matching watchparty) and raise the entry threshold for the *first* tier
  from 0.1s to something nearer 0.3-0.5s so you're not nudging for
  imperceptible drift.

### 3. Concrete buffering-detection logic using YouTube IFrame API's BUFFERING state (code 3)

Today, `page.tsx` ~line 415 only reads `PlayerState.BUFFERING` to avoid
calling `player.playVideo()` while buffering. The drift/rate-correction
branches above it (lines ~354-411) run unconditionally, including while the
player might be mid-recovery from a stall. Concrete change: capture the
player's current state once near the top of `onPlaybackUpdate` (it's already
read later, at line ~414 — hoist that read up) and short-circuit all
drift-correction branches when `currentState === PlayerState.BUFFERING`:

```ts
const currentState = player.getPlayerState(); // hoist this read up from ~line 414
if (currentState === PlayerState.BUFFERING) {
  // Player is recovering from a stall; getCurrentTime()/drift math is
  // meaningless right now and setPlaybackRate() cannot speed up buffering.
  // Skip correction this tick; let it resolve, then correct on the next
  // onPlaybackUpdate or MEMBER_CHECK tick once state flips back to PLAYING.
  return;
}
```

Additionally, track *when* buffering started and *how long* it lasted (via a
ref, set on transition into `BUFFERING`, read on transition out) — if a
member was buffering for, say, 3+ seconds, it is likely significantly behind
by the time it recovers, so the very next correction check after exiting
`BUFFERING` should be allowed to seek even if it would otherwise only be in
"soft sync" territory — i.e., treat "just recovered from a long buffer" as a
forced bypass of the normal hysteresis/dead-zone (recommendation 5 below) for
one check. This is the IFrame API equivalent of the WHATWG `waiting`→`canplay`
pair gating corrections (§2): never try to "fix" drift while the state is
`BUFFERING` (code 3); always re-evaluate immediately on the `BUFFERING→PLAYING`
transition, which `onStateChange` already reports (currently ignored —
`page.tsx` lines ~230-260 just logs it via `serverLog`).

### 4. Reconnect/catch-up flow for the Ably + YouTube-IFrame-API architecture

Nothing like this exists today (`isConnected` from `useRoomAbly.ts` is wired
only to a UI "ONLINE/OFFLINE" badge — `page.tsx` lines 1110, 1389-1390 — not
to any correction logic). Recommended flow, two independent trigger sources
that should both funnel into the same "force immediate correction" function:

- **Ably connection events** — `useRoomAbly.ts` already listens to
  `ably.connection.on('connected'/'disconnected'/'failed', ...)` (lines
  124-137) purely to set `isConnected`. Add a transition-specific callback
  (e.g. `onReconnected`) fired specifically on the `disconnected`→`connected`
  (or `suspended`→`connected`) edge, distinct from the very first `connected`
  on mount. Per Ably's own docs (§3), if the gap was under ~2 minutes,
  `resume` is automatic and any messages are delivered with the channel's
  listeners already attached — but there may still have been a multi-second
  gap during which no `playback:update` arrived, so the member's local
  `actualTime` could now be arbitrarily stale.
- **Page Visibility** — add a `document.addEventListener('visibilitychange', ...)`
  effect (there is currently none anywhere in `page.tsx`). On the
  `hidden → visible` transition, don't wait for the next `MEMBER_CHECK`
  tick/next broadcast — the tab may have been frozen by the browser for
  longer than `SYNC_INTERVALS.MEMBER_CHECK` (1000ms) or
  `CREATOR_BROADCAST` (2000ms) suggests, per the throttling behavior
  documented by MDN's Page Visibility article (§3).
- **Unified handler**: both triggers should call one function that (a) for a
  **member**: re-fetches current room/playback state from the existing REST
  endpoint (the DB already has the latest creator-pushed state — no need to
  wait for the next Ably `playback:update`) and runs the normal drift-check
  logic immediately with `immediate`-style bypass of any hysteresis dead zone
  (recommendation 5) since this is a known-stale read, not routine jitter;
  (b) for the **creator**: force an immediate broadcast
  (`updatePlaybackState(currentTime, isPlaying, /*immediate*/ true)`,
  already supported by the function's signature at line 647) rather than
  waiting for the `requestAnimationFrame` loop to notice — that loop itself
  will have been throttled/suspended by the same backgrounding, per MDN's
  note on `requestAnimationFrame` being stopped in hidden tabs.

### 5. Hysteresis to prevent oscillation near threshold boundaries

Mirror Syncplay's pattern directly (§5): define **separate enter and exit**
thresholds per tier instead of one boundary used both ways, and persist
"currently in corrected state" in a ref so the exit check only fires once
drift has fallen meaningfully *below* the entry point, not merely dipped back
under it:

```ts
// Illustrative — not exact code, just the shape of the fix
const inCorrectionRef = useRef(false);
const ENTER = 0.5, EXIT = 0.15; // asymmetric, cf. Syncplay's 1.5 / 0.1
if (!inCorrectionRef.current && drift > ENTER) {
  inCorrectionRef.current = true;
  // start nudging
} else if (inCorrectionRef.current && drift < EXIT) {
  inCorrectionRef.current = false;
  // revert to 1.0x
}
// while inCorrectionRef.current is true and EXIT <= drift <= ENTER: hold current rate, don't re-evaluate tier
```

This replaces the current `setTimeout`-based reset (lines 396-400, 410) with
state that's keyed to the *next measured drift*, not a fixed wall-clock
duration — avoiding the case where a `setTimeout` reset fires back to 1.0x at
exactly the moment the next `onPlaybackUpdate` tick measures drift still
sitting right at the boundary, re-triggering a nudge immediately. Also worth
adopting Syncplay's debounce for the hard-seek path specifically (not just
the rate tiers): require `drift > HARD_SYNC` to hold for a short sustained
window (e.g. 2 consecutive `playback:update` messages, mirroring Syncplay's
`behindFirstDetected`) before actually calling `seekTo`, since a single
outlier latency sample should not be enough to justify a jarring hard seek.

### 6. Network-adaptive correction aggressiveness

The data needed already exists and is already computed — it's just thrown
away. Concretely:
- Maintain a small rolling buffer (or EWMA) of the per-message `latency`
  values already computed at `page.tsx` line 338, and derive a jitter
  estimate from their variance (or simply `max - min` over the last N
  samples).
- When jitter is high (connection is unstable), **widen the dead zone and
  lower the max correction rate** — don't chase noisy measurements with
  aggressive rate changes; a visible speed-up/slow-down every second because
  the latency estimate is bouncing around is worse than tolerating slightly
  more drift. When jitter is low (stable, low-latency connection), the
  existing tiers can be left as-is or tightened.
- This is the same spirit as AWS's jittered-backoff reasoning (§6) applied to
  correction instead of retry: don't apply a fixed, deterministic reaction to
  every measurement when the underlying signal is known to be noisy — let the
  observed variance inform how hard to react.
- Concretely wire this into the existing `drift` branches in `onPlaybackUpdate`
  (~lines 354-411): compute `jitterEstimate` from the latency ref, and scale
  the tier boundaries (`0.1/0.5/1.5`) and/or the chosen rate up or down by a
  factor derived from it before applying `setPlaybackRate`.
