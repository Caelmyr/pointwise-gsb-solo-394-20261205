# Meter Strip

Compose two click voices on a shared bar, or let each voice loop on its own cycle. A voice's strengths are space-separated 0 (rest), 1 (normal) and 2 (accent). Its positions are equally spaced over the bar (shared-bar mode) or over its own cycle length in ticks (own-cycles mode), then shifted by the phase in ticks. There are 480 ticks per beat. A shifted step keeps its strength and wraps across the edge of its cycle.

In own-cycles mode neither voice restarts the other, and two ensemble loops are taken from the same start (tick 0):

- **Teacher loop (score reset)** — the first tick where both voices return to the step numbering their scores started at: the least common multiple of the two whole cycle lengths.
- **Short loop (event reset)** — the first tick where each voice's hits, rests and strengths recur in the same order. A voice whose cycle repeats exactly (e.g. two identical halves) counts with its shorter audible period, so the loop may close while a voice sits at a different step number.

The panel shows each loop's earliest reset tick and the concrete condition that forbids anything shorter. Because a rehearsal machine repeats one whole number of samples, the rendered output is lengthened until the tick grid and the sample clock return to the same phase; the score reset and the true output length are shown separately. Triggers land on the nearest sample of their exact accumulated time, and only a tail crossing the seam is spliced onto the file head — cycles are never tiled. The trigger table lists each captured tick, its original step number and its actual sample position.

Render the score and audition both loops, both voices together or individually. Download the selected mono 16-bit PCM WAV. Editing any setting retires earlier audio until the next render. Save and reopen the exact editable score — mode, both cycles and both phases — in the same browser (version 2 files; version 1 shared-bar saves still open).

Run `python3 -m http.server 21394 --bind 127.0.0.1` from this directory and open `http://127.0.0.1:21394/`. Run `node --test --test-reporter=tap` for the tests. Run `node scripts/audition.mjs` to render the example rehearsal score to WAV files and trigger tables under `out/`.
