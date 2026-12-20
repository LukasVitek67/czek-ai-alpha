# Model quality through the czek-ai harness

On December 20, 2026, we ran the same three browser-scored fixtures against three FreeLLMAPI model IDs using `test/bench-real/run.mjs`, the current czek-ai guard and an isolated OpenCode profile. Each model had one run per fixture. Each run had a three-minute deadline.

| FreeLLMAPI model | Calculator | Maze | Café | Evidence |
| --- | ---: | ---: | ---: | --- |
| nemotron-3.5-lightning | 7/8 | 8/8 | 9/9 | Graded |
| deepseek-v4.1-flash | — | — | — | No graded artifact or model tokens in the transcript |
| qwen3.8-flash-next | — | — | — | The route rejected the request for tool calling |

The calculator missed the decimal precision check for 0.1 + 0.2. The café passed all browser checks before the deadline expired while the session was still active. The archive counts a task as successful when its browser checks pass. The three Nemotron runs were recorded as individual-model evidence. The other six attempts describe provider or harness availability until a run produces attributable model output.

The tier scorecard requires three recent individual runs and two successfully completed fixture types. Results are ordered by breadth, a Wilson lower bound for the pass rate, and time to success. Multi-model race runs are preserved for evaluating the harness. Provider uptime remains visible separately.

The official Strata Control 0.1.85 Windows package was verified against its published digest. A local `launch --plan` for Qwen4 Compact reported a 27.2 GB model download and identified this PC's gfx1103 integrated Radeon as unsupported for that preset. The hardware check completed without downloading weights.
