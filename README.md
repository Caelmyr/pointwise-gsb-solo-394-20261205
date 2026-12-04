# Meter Strip

Compose two cyclic click voices on a shared bar. A voice's strengths are space-separated 0 (rest), 1 (normal) and 2 (accent). Its positions are equally spaced over the bar, then shifted by the phase in ticks. There are 480 ticks per beat. A shifted step keeps its strength and wraps across the left or right edge of the score.

The workbench now plugs the polyrhythm into a peak-limited rehearsal device. Set a symmetric 16-bit PCM ceiling `±L` (integer code units, default `14300`). One Render computes **two deliverable drafts from the same score and the same ceiling**:

- **档一 · 统一比例 (`uniform`)** — both voices are multiplied by one fixed gain `g`, so their original relative dynamics are preserved. `g` is the largest value in `[0,1]` for which every sample of `g·(A+B)` stays inside the ceiling; if the raw mix already fits, `g = 1`.
- **档二 · A 参照，B 逐击限幅 (`sequential`)** — voice A is the frozen accompaniment reference (not one sample changes). B strikes are visited in their actual onset sample order (wrapped phases included). The running mix starts as A and accumulates already-adopted B strikes. For the strike in hand, the complete 192-sample one-shot (at the chosen sample rate) is scaled by one ratio from start to full tail; every positive/negative sample where it overlaps the running mix is checked, and the ratio is the maximum safe value in `[0,1]`. A strike that does not cross the ceiling keeps ratio `1`. All scaling happens in floating point before 16-bit quantization — there is no post-PCM hard clipping. If A alone already exceeds the ceiling, the panel states that 档二 cannot be delivered (with A's actual peak and frame) and disables its audition/download.

The bar view keeps the original one-bar grid and dots, and adds red dashed markers at the actual limit frames of the constrained B strikes (hover a report row to highlight its marker).

## Audition and export

After Render you can audition:

- `试听 · 档一合奏` and `试听 · 档二合奏` — the two ensemble mixes;
- `试听 · 选中稿 A 声部` / `选中稿 B 声部` — the two stems of the draft selected by the 档一/档二 radio cards.

Downloads always export the **adopted (selected) draft**: `meter-strip-<draft>-mix.wav`, `meter-strip-<draft>-voice-A.wav`, `meter-strip-<draft>-voice-B.wav` (mono 16-bit PCM at the chosen rate, one bar). The report table lists every B strike: step, actual start frame, time, strength, adopted ratio/percentage, first PCM limit frame, and the actual peak (code magnitude) before and after that strike's scaling. Summary cards show each draft's common gain / reference peak / final peak.

`Save score & draft` persists the score, the ceiling and the selected draft under `meter-strip/workbench-v2`; `Open saved` restores them and recomputes both drafts for review. Editing the score or the ceiling invalidates the computed audio and disables audition/download until Render is pressed again; downloads are always serialized from the current computation, so stale audio can never be downloaded.

## Reproducing the brief's fixture

8 kHz · 240 BPM · 1 beat · ceiling `14300`:

- Voice A: `2 1 2 1 2 1 2 1 2 1 2`, phase `0`
- Voice B: `2 1 2 1 2 1 2 1 2 1 2 1`, phase `1`

The raw mix peaks at **15585 codes at frame 364**. B's third strike starts at frame 338 (accent) and its first limiting frame is **364** — 26 samples into its tail, where its positive lobe meets A's third accent onset at frame 364. 档二 gives B3 ratio `0.628723…` (62.9%), with pre-peak `15585` and post-peak `14300`. The other constrained B strikes are B5 (start 671 → limit frame 727, 15142 → 14300, ratio ≈ 0.720958) and B11 (start/limit frame 1671, 15281 → 14300, ratio ≈ 0.919081). 档一 uses the single common ratio `0.917556…` and also lands at exactly 14300 @ frame 364. Lower the ceiling to `12000` to see 档二 refuse (A alone peaks at 12124); change B phase to `-1` to exercise the wrapped onset at frame 1996 and sample-order processing.

Run `python3 -m http.server 21394 --bind 127.0.0.1` from this directory and open `http://127.0.0.1:21394/`. Run `node --test --test-reporter=tap` for the tests (30 original mechanics tests plus the `test/limiter.test.mjs` oracle, ordering, impossibility, phase and property checks).
