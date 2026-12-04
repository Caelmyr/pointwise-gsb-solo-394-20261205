# Meter Strip

Compose two click voices on a shared bar. A voice's strengths are space-separated 0 (rest), 1 (normal) and 2 (accent). Its positions are equally spaced over the bar, then shifted by the phase in ticks. There are 480 ticks per beat. A shifted step keeps its strength and wraps across the left or right edge of the score.

Render the score and audition both voices together or individually. Download the selected mono 16-bit PCM WAV. This original workbench produces a single-bar preview, using the same gain in each audition. Save and reopen the exact editable score in the same browser.

Run `python3 -m http.server 21394 --bind 127.0.0.1` from this directory and open `http://127.0.0.1:21394/`. Run `node --test --test-reporter=tap` for the tests.
