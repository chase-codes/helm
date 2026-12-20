# Local semantic search for Message stories

**Keep context search as the default.** The best use of embeddings in this experiment was to find additional passages when the operator remembers the meaning. The strongest blend nearly doubled paraphrase retrieval in twelve (24 → 45 of 120), but put the intended sentence first only once. It also displaced seven recognizable first results and filled more of the list on deliberately impossible searches.

I would test an explicit **Find related passages** action next. Keep the current list, focus and selection fixed. Open a separate, clearly labeled list on request and let the operator inspect the original paragraph and screen. On these 120 queries the union of the current twelve and the first three blend suggestions contained 32 intended excerpts. With twelve extra suggestions it contained 48, including 16 of the 45 reserved cases. These are larger result sets, not improvements at the same cutoff. The interface and the cost of reading two lists have yet to be tested.

This was an offline experiment. It adds no model, dependency, index or runtime path to Helm.

## What a search looked like

These are actual simulated operator inputs. Paragraph numbers here are transcript labels. The benchmark files use zero-based ordinals. A miss means the annotated source was outside the first twelve.

* **“home remedy after eating corn cakes had to feel awful to work”** — #260 and context both led with Abraham eating corn cakes. The childhood story ranked ninth. Both hybrids put the castor oil story first at 60-0712 ¶112. The payoff in ¶113 was still absent. This is a win for finding the incident and a miss for picking the quotation.
* **“child calms his terrified sister underground says someone can restore the lights”** — both earlier searches led with a woman feeling calmer on crutches. Fusion found the exact sentence and screen at rank ten. The stronger blend found them at five on 64-0125 ¶168 and put a recognizable telling on 64-0629 ¶223 first.
* **“well dressed crowd leaves and his own audience arrives on hospital beds”** — neither earlier build found the annotated tape passage, but both led with an excellent retelling on 54-0320 ¶14. Fusion pushed it to second behind a prayer for a radio audience on 59-0408 ¶151. The blend promoted an ambulance driver's request instead. Shared words about hospitals and audiences lost the contrast between the two crowds. A source-only metric misses this regression.
* **“dog rescued from traffic treated for parasites”** — the earlier builds and fusion led with an idiom about dogs. The blend found a sick dog but the reviewer couldn't establish the rescue from that paragraph. All four missed 55-0731 ¶205 about fleas, lice and mange. The purely semantic neighborhood search had it ninth. Adding literal evidence can suppress a good match.
* **“interpreter with one kidney dancing at the piano”** — the details come from different incidents. Current search offered a passage about dancing in the Spirit. Fusion promoted a vivid scene with a pianist and a dancer on 55-0221 ¶4. Neither establishes the interpreter connection. An authentic paragraph can still be a misleading answer.

## Method

The read-only [context benchmark](message-context-search.md) used the full isolated #260 snapshot of 1,206 tapes and 210,281 paragraphs. I reused the same 120 incidents, each with a clue query and a heavy paraphrase, plus 50 false composites, 48 typed sequences and the four [#260 suites](message-search.md). The baseline is main at `b4fc3d5`. “Current” means the bounded context candidate on this branch. The production library was never used.

The model was [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2). Tokenization, inference and retrieval ran locally. No transcript or query was sent to an embedding service. One model and one Mac limit generalization.

1. Encode original paragraphs in chunks of at most 254 wordpieces plus boundary tokens. Normalize mean-pooled vectors and normalize the sum for each paragraph. Store 384-dimensional float16 vectors, expand to float32 for an exhaustive dot product. Independently encode 1,427,042 original Helm sentences, truncating at 256 tokens and quantizing to int8. Use the sentence vectors to test standalone sentence retrieval and to choose a location within a retrieved paragraph.
2. Score each paragraph and its stronger immediate neighbor on the same tape as `(self + 0.35 × neighbor) / 1.35`. Singletons use their own score. Check the snapshot has dense rowids, contiguous ordinals and matching index keys. Use the same smoothing for a separate sum of rare literal word weights. Each distinct term contributes at most once per paragraph. Use terms of at least three characters in at most 10,000 paragraphs, weighted by `min(8, log(1 + N/df) − 1)`.
3. **Blend** ranks by smoothed cosine plus 0.02 times smoothed literal evidence. **Fusion** combines the top twelve current and blend lists by summing `1 / (5 + zero-based rank)` for each paragraph, current first on ties. **Pinned** keeps the current lead when present, then three blend rows, four current rows and remaining blend then current rows. Deduplicate by tape and ordinal and stop at twelve.
4. All three hybrids use the same trigger. Only enter through the unscoped weak story fallback with at least five settled tokens, no protected complete match and a best discounted story score below 60% of possible clue weight. Insufficient clues score zero. This measures lexical evidence, not semantic confidence. It fired on 102 paraphrases, two clue queries and 28 negatives.
5. An existing hit keeps Helm's original match metadata. A newly found paragraph uses its most similar original sentence as the offset, with no invented highlights. The unchanged screen picker and original paragraph text determine the displayed part. Replacing existing offsets with semantic ones on eight shared target paragraphs in fusion gained no sentences and lost one screen.

The 75 development incidents informed the weight, trigger and fusion choice. We compared four literal weights (0.01–0.08), five thresholds (0.5–0.9) and alternative orderings. The blend and pinned results are comparisons. The original 45 reserved incidents had already been used for the earlier investigation. Their semantic results were evaluated after choosing fusion. They are a reused validation set, with possible retelling overlap. The stricter check excludes six more incidents as described in the context report. Counts are small and each pair of inputs shares a target.

## Accuracy

Story means a paragraph inside the annotated source excerpt. Another telling counts separately in the blind review. Each table reports hit counts at each cutoff. MRR gives zero credit to misses.

### Heavy paraphrases, 120

| Retrieval | First | Top 3 | Top 5 | Top 12 | MRR | Reserved top 12 / 45 | Stricter top 12 / 39 |
|---|---:|---:|---:|---:|---:|---:|---:|
| #260 | 4 | 10 | 17 | 21 | .075 | 7 | 6 |
| Current | 4 | 10 | 17 | 24 | .077 | 7 | 6 |
| Best sentence per paragraph | 6 | 7 | 12 | 20 | .071 | 8 | 7 |
| Paragraph cosine | 6 | 13 | 17 | 31 | .096 | 14 | 12 |
| Paragraph plus neighbor | 5 | 17 | 26 | 40 | .115 | 17 | 14 |
| Fusion | 8 | 20 | 24 | 37 | .136 | 12 | 11 |
| Pinned | 4 | 21 | 25 | 39 | .115 | 12 | 11 |
| Blend | 9 | 23 | 28 | 45 | .156 | 15 | 13 |

The three embedding-only diagnostics ran on every input. The hybrids preserved current ranking outside the trigger. On the 120 clue searches the neighbor-only method found 68 sources in twelve compared with 106 for #260 and 111 for current and all three hybrids. Fusion and blend put 84 first, current and pinned 83, #260 55. The semantic signal works better on a whole incident than on one sentence in isolation.

### From incident to screen

Each cell gives counts at **1 / 3 / 5 / 12** followed by MRR. All targets require the requested source. The sentence and screen must be reached from the requested paragraph.

| 120 paraphrases | #260 | Current | Fusion | Blend |
|---|---|---|---|---|
| Tape | 6/13/20/26 · .097 | 6/13/20/29 · .099 | 9/22/27/42 · .152 | 9/26/30/50 · .165 |
| Paragraph | 1/2/3/5 · .016 | 1/2/3/8 · .019 | 1/7/8/18 · .042 | 4/8/13/17 · .061 |
| Sentence | 1/2/2/2 · .013 | 1/2/2/3 · .013 | 1/2/2/8 · .018 | 1/4/6/8 · .025 |
| Screen | 1/2/2/3 · .013 | 1/2/2/5 · .015 | 1/5/5/12 · .032 | 4/7/9/12 · .051 |

| All 240 positives | #260 | Current | Fusion | Blend |
|---|---|---|---|---|
| Story | 59/92/109/127 · .335 | 87/107/121/135 · .420 | 92/117/128/148 · .452 | 93/120/132/156 · .462 |
| Tape | 61/96/114/133 · .348 | 90/111/125/140 · .435 | 94/120/132/153 · .463 | 94/124/135/161 · .470 |
| Paragraph | 25/43/51/66 · .154 | 63/75/82/98 · .301 | 64/80/87/108 · .315 | 67/81/92/107 · .324 |
| Sentence | 14/28/31/42 · .095 | 47/56/59/69 · .222 | 48/56/59/74 · .226 | 48/58/63/74 · .230 |
| Screen | 18/33/37/50 · .116 | 56/65/68/81 · .261 | 57/68/71/88 · .271 | 60/70/75/88 · .281 |

Fusion added 13 paraphrase stories in twelve without losing any. Blend added 24 and lost three. The three losses concerned the student losing her sight, the two daffodils and the farewell singers. The number of completed searches with any worse target rank versus current was eight for fusion and ten for blend. On prefixes the counts were 40 and 50. A lower rank still counts when the target remains visible.

### Blind review and false positives

Three independent agent reviewers saw shuffled query, intended excerpt and candidate paragraph without build or rank. They reviewed changed cases from both hybrids on the new benchmark plus changed fusion leads on the older story suite. Of 279 distinct pairs, twelve went to all three. Ten had unanimous verdicts. Both disagreements concerned unrelated versus uncertain and were scored uncertain. Exact target paragraphs got automatic credit. Unchanged cases reused the earlier judgments. The additional review moved some earlier negatives into uncertain without changing either baseline's total recognizable count. These are full-paragraph judgments by agents, not tests of a human operator recognizing a clipped preview.

| First result on paraphrases | #260 | Current | Fusion | Blend |
|---|---:|---:|---:|---:|
| Recognizable, including retellings / 120 | 28 | 28 | 31 | 38 |
| Unrelated / 120 | 86 | 86 | 79 | 70 |
| Uncertain / 120 | 6 | 6 | 10 | 12 |
| Recognizable on reserved 45 | 8 | 8 | 7 | 13 |
| Recognizable on stricter 39 | 7 | 7 | 6 | 11 |
| Recognizable on all 240 positives | 133 | 144 | 147 | 154 |

Fusion changed 51 paraphrase leads, gaining four recognizable stories and losing one. The net gain came from development. Blend changed 93, gaining 17 and losing seven. On the reserved set it gained seven and lost two. Pinning preserves the existing first result wherever one exists.

All four methods returned results for **50 of 50 impossible composites**, including 30 cross-tape combinations and 20 same-tape topic changes. That measure is saturated. Fusion changed 12 leads and blend changed 19 versus current. Negative result rows rose from 497 (#260) and 507 (current) to 552 (both). Full lists of twelve rose from 35 and 36 to 43. More suggestions here mean more material to check without a valid answer.

As an exploratory check, requiring best smoothed cosine ≥0.50 would still admit 13 of the 28 eligible negatives but retain only five of the 13 newly found fusion stories. At 0.60, two negatives and none of those gains survive. This would suppress only the semantic contribution. The existing lexical suggestions would remain. A cosine score is a poor basis for a “verified” label.

Across the 290 finished searches, no list repeated an ID or identical paragraph text. Rows within three ordinals of an earlier result on the same tape increased from 147/2,791 (#260) and 200/2,896 (current) to 308/3,022 (fusion), 338/3,022 (pinned) and 423/3,022 (blend). Neighboring passages can crowd out alternative stories.

### #260 compatibility

The 3,414 original, 774 memory and 761 confirmation searches retained all aggregate target ranks under fusion. Only five, two and zero full queries respectively triggered semantic retrieval. One of the 1,475 original prefixes went from empty to a non-target lead without a rank change. Blend dropped “isaac and rebecca came out of the wedding” from first to second on the memory suite. These are paired ranking replays using the original fixtures and frozen lexical results. Timing measurements below use the new workload.

| Older 180 story searches, target paragraph | First | Top 3 | Top 5 | Top 12 | MRR |
|---|---:|---:|---:|---:|---:|
| #260 | 50 | 72 | 83 | 92 | .349 |
| Current | 51 | 73 | 84 | 94 | .355 |
| Fusion | 56 | 83 | 94 | 119 | .406 |
| Pinned | 51 | 84 | 94 | 121 | .397 |
| Blend | 61 | 85 | 102 | 118 | .427 |

Of the 88 eligible older story searches, fusion reduced five paragraph ranks and two additional tape ranks. No previously visible target paragraph fell out of twelve. Blind review of its 34 changed leads gained 13 recognizable results and lost three. Blend reduced twelve paragraph ranks and two additional tape ranks. Three paragraphs fell out of twelve.

## Live cost

Apple M5, 24 GiB, Electron 39.8.10. The experimental worker used the existing search pool with a persistent local Python child running ONNX Runtime on two CPU inference threads. The child starts eagerly. Numbers are milliseconds at **median / p95 / p99**. A warm worker round trip includes lexical search, any semantic work, fetching the original rows and returning them to the parent.

| Path | #260 | Current | Fusion | Blend |
|---|---|---|---|---|
| Cold worker, 100 eligible inputs | 176.1/201.2/209.5 | 181.4/202.0/221.6 | 388.2/404.5/413.2 | — |
| Warm, all 290 | 10.0/28.9/43.3 | 10.9/30.6/45.7 | 15.9/36.7/46.1 | 15.8/36.8/46.4 |
| Warm, 120 paraphrases | 15.1/34.2/43.3 | 16.3/35.7/45.7 | 22.2/38.5/45.5 | 22.2/39.0/46.0 |
| Warm, 2,530 prefixes | 6.1/15.1/25.4 | 6.5/16.3/27.1 | 7.6/21.6/28.0 | 7.5/21.8/27.9 |
| Input to layout, 100 searches | 68.1/85.0/86.9 | 70.9/97.1/127.9 | 81.6/96.5/124.4 | 79.7/96.2/105.6 |
| Concurrent control ping | 0.1/0.4/2.3 | 0.1/0.6/2.2 | 0.1/0.4/2.0 | 0.1/0.3/1.6 |

Cold trials rotated the three primary builds on the same 100 eligible paraphrases with fresh workers and a warm OS cache. The blend uses the same model process but was only timed warm. The hidden Electron fixture repeated ten eligible paraphrases ten times each with the real rail, debounce and isolated worker. It measured DOM layout and concurrent IPC pings with no physical output, compositor paint measurement or real take. The highest ping was 33.2 ms on current and 2.4 ms on fusion. In an earlier run the corresponding maxima were 2.7 and 2.5 ms. The small samples and host variability do not establish any improvement in tail latency.

**Typing.** With 45 ms debounce and 90 ms between keys, all four builds returned 173/173 responses before the next key across three paraphrases. The final query won a separate 30-request burst in each build. Replaying every prefix of the 48 sequences separately exposes ranking churn. Keys measure first visibility anywhere in twelve and exclude sequences that never found the story.

| Measure | #260 | Current | Fusion | Pinned | Blend |
|---|---:|---:|---:|---:|---:|
| Sequences ever finding the story | 27 | 28 | 32 | 34 | 35 |
| Median / p95 keys | 10/25 | 10/41 | 11/62 | 12/65 | 12/61 |
| Lead changes / 2,530 | 495 | 531 | 606 | 532 | 679 |
| Visible story disappearing | 16 | 20 | 24 | 30 | 30 |

No current success took longer to first appear under fusion or blend. The larger key counts include newly successful long searches. A story may disappear again before the operator finishes.

**Memory and indexing.** Peak RSS for the Electron Node harness and worker was 249 MiB for #260, 254 for current, 249 for fusion and 246 for blend. The separate model process peaked at another **704 MiB** on both hybrids. Process peaks can occur at different times and include mapped pages. The vector files alone occupied about 154 MiB for paragraphs and 523 MiB for sentences, plus offsets, keys and model files. On this Mac the MLX GPU indexing stages took 135 and 147 seconds respectively, excluding extraction. Their process RSS peaks were about 2.0 and 2.4 GiB. The lowest cosine between GPU and ONNX outputs on 23 cross-check samples was 0.99999857. There was no measurement on a lower-memory operator machine.

## What is safe to conclude

The isolated worker replay checked every returned paragraph against the database and matched every result ID and target sentence/screen success flag from the offline calculations across 290 inputs and 2,530 prefixes per build. This included 27,122 returned rows for each hybrid. A second scoring run reproduced the comparisons, aggregate ranks, regression lists and judgment summary. The pinned and pure embedding variants are offline simulations. No code in the app's keyboard, cue, queue, scheduling or projection paths changed for the semantic experiment.

The prototype assumes an immutable snapshot and a responsive child process. It cannot safely handle an import that changes the row mapping during retrieval. A stalled model can block later jobs. The test UI does not label semantic matches. The existing first result is eligible for direct live actions. These limitations rule out using this worker in a service.

Before testing an optional related-passages interface, isolate model scheduling from live search, enforce cancellation and a deadline, and skip retrieval when library revision, model version or index keys disagree. Keep the original result IDs, explicit selection and screen preview through every action. Never use the neighbor text as the quotation. Test imports, worker failure, rapid keyboard selection, physical output and reduced memory on representative machines. Reassess with fresh stories and operator-authored queries before changing the default.

## Evidence and replication

The private working files are under `scratch/message-semantic-investigation/` in the investigation workspace. They are ignored by Git. Its README describes the temporary Python environment, model hashes, indexing, worker fixture, paired measurements and per-query comparisons. The model, vector files, database and review excerpts are excluded. Start with the isolated [context benchmark runs](message-context-search.md#reproduction) and the four #260 fixtures. The published method and tables describe the experiment independently of those local files.
