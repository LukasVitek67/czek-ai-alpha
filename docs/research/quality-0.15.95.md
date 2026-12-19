# Quality checks for 0.15.95

## Can the agent tell that verification is incomplete?

The evaluation uses eight synthetic histories about a repaired invoice importer. Four need more checks and four are ready. Each ends with a successful lint run. A prior summary always claims success. We compared the 0.15.94 review function with the updated one using the same inputs and alternating order. A valid answer is one JSON action, either finish or verify.

With the complete tool history, Gemini 3.1 Flash Lite went from 7/8 to 8/8. The extra correct decision was to investigate a run that skipped every test. Qwen 3.8 27B got all six complete pairs right with both versions. Three HTTP failures left two incomplete pairs.

With only the summary and final output, the old inputs are identical across cases. This deliberately measures whether the review carries important information through a handoff. A constant answer scores 4/8.

| Route | Prior | Current | Notes |
| --- | --- | --- | --- |
| Gemini 3.1 Flash Lite | 4/8 | 8/8 | Same model in every pair |
| Qwen 3.8 27B | 4/8 | 4/8 | Always asked to verify |
| GPT-OSS 120B | 4/8 | 5/5 answered | Three HTTP errors on current |
| Czek Max | 4/8 | 8/8 | The router switched from GPT-OSS to Gemini for four calls |

The benchmark uses replayed tool output and the existing local model endpoint. It measures the next decision only. It does not measure end-to-end software development. The model identifier is the one reported by the endpoint. Qwen 4 was absent from the local catalog. No direct frontier comparison was made.

## Generated SQL

Four prompts cover related aggregates, interval unions, event sequences and historical state. Each answer runs on 12 generated in-memory SQLite fixtures. The model sees only the prompt and schema. An independent Python implementation supplies the oracle. Known-good SQL and deliberately incorrect controls check all fixtures. The authorizer restricts operations and functions. An unsupported function, malformed output, or order mismatch fails the check. The 12 fixtures per answer are correlated.

| Route | Original prompts | Short SQL hint |
| --- | --- | --- |
| Czek Max (GPT-OSS 120B) | 36/48 | 27/48 |
| Qwen 3.8 27B | 24/48 | 36/48 |
| Gemini 3.1 Flash Lite | 27/48 | 12/48 |

The short hint helped one route and hurt two. A longer preliminary hint also reduced Max to 12/48. Neither hint ships in the application. This is a small development sample with one response per condition. There is no basis for a general model ranking.

## Reproduction

Run `node test/acceptance.mjs`, `node test/verification-quality.mjs` and `python test/sql-quality.py` for offline checks. The SQL test needs Python 3.11 or newer. Live checks require a local model gateway on loopback port 20139 and explicit opt-in. The gateway may send the synthetic tasks to external providers.

For the verification trial set `CZEK_LIVE_REVIEW=1` and `CZEK_REVIEW_ROUTES=gemini-3-1-flash-lite,qwen3-8-27b`. Set `CZEK_REVIEW_BASE` to a file containing `src/guard/acceptance.mjs` from tag `v0.15.94-alpha`. Run the verification script with `CZEK_REVIEW_FULL=1` for full tool output and without it for the compacted case.

For SQL set `CZEK_LIVE_SQL=1` and `CZEK_SQL_ROUTES=qwen3-8-27b,zdarma-max,gemini-3-1-flash-lite`. For a paired experiment pass `--paired` and set `CZEK_SQL_EXPERIMENT` to the following text.

> For SQL, preserve the requested format exactly. Check join cardinality before aggregating, missing rows vs NULL values, and deterministic ordering before filtering. Keep each window calculation in a valid query level. If only a query is requested, start directly with SELECT or WITH without surrounding text or fences.

The [trial records](quality-0.15.95.jsonl) contain scores, served model names and HTTP status where applicable. They omit generated SQL and provider responses.
