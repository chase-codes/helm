# Finding a Message across paragraphs

**Recommendation.** Keep the bounded context search for an operator trial. It helps most when an operator remembers a few distinctive words from different parts of an incident. For heavily paraphrased memories, see the [local semantic search investigation](message-semantic-search.md). Always check the displayed passage before taking it live.

For example, “Scottsburg puppy mange powder” moved the requested paragraph from third to first. Put a clue from the line you want last. The strongest window can supply evidence from neighboring paragraphs, but the result, highlight and screen belong to one original paragraph. The operator can still choose a different result or part.

## What changed since #260

* Keep the title, reference, spelling and phrase paths. The existing story fallback runs only for weak wording matches below 4.5 points per token with at least three settled tokens. Title-only protection and tape scope still apply.
* Reuse the same uncommon words, inflections and posting lists. A bit per distinct clue makes it cheap to test windows of up to five paragraphs. A global search shortlists 24 windows, at most 120 additional rows. A scoped or small-library search uses the rows already loaded. The shortlist assumes Helm's transactional, ordinal insertion order. A tape-start cache follows the paragraph revision. Actual scoring checks tape ID and continuous ordinals. A gap breaks the window.
* Count each clue once at its best weight. Divide the sum by 1 + word distance / 1,000, with a hard limit of 400 words. Keep the separate 80-word scorer for single paragraphs. Only promote the strongest new result if it scores at least 11, has 80% of the available clue weight, and beats the strongest accepted single paragraph's undiscounted evidence by over 10%. Other strong windows can fill unused slots. Keep one row per tape and ordinal.
* Select the last matched **query** clue in the winning window. Return its actual transcript spelling and offset within its own row. The score never creates a combined quotation. Only that anchor is highlighted for a context hit, so repeated words elsewhere cannot move the selection onto another screen. There is no new IPC field, index migration, network request or background model.
* Worker scheduling, read transactions, superseded-query handling, keyboard behavior, cue, queue, schedule, Go live and projection validation are unchanged. The new tests exercise the repository through the actual screen picker and slide builder. The UI tests run with live output disconnected.

## Evidence

Both builds used the same isolated copy of the #260 benchmark snapshot, 1,206 tapes and 210,281 indexed paragraphs. The baseline is main at `b4fc3d5`. The app's production library was never opened. The worker write trial writes only to an additional private copy. The source fingerprints for the previous 180 stories and the new excerpts all passed.

Three independent authors read adjacent transcripts without seeing retrieval results. Each selected 40 incidents from 40 tapes in one era and wrote a clue query and a substantially reworded query aiming at the same sentence. The range covers the relevant excerpt, which can be shorter than the full story. Of 120 excerpts, 71 span at least three paragraphs. The desired sentence is in the last paragraph in 81 and the first in 11. This favors later details. These are simulations, with two correlated queries per source.

We grouped known retellings before retrieval, reserving the latest author's set and five earlier sources, including possible overlaps. The split has 150 development and 90 reserved positive searches. No reserved search results informed the scoring thresholds. Independent review found possible overlap with older benchmarks used for regression checks. The stricter sensitivity check drops six sources from validation, including the entire Davis family (e31, m12, l8, l15, l16, l35). That leaves **78 searches**. An unrecognized retelling can still exist. All tapes remain searchable in every trial. Validation was rerun after review fixes.

### What counts as correct

A source-story hit lies in the annotated range on the requested tape. A tape hit is any quote on that tape. Paragraph, sentence and screen require the exact paragraph. Sentence and screen additionally require the renderer’s actual landing position, compared with the author's target sentence and its screen at 55 words. An independently judged retelling can be right for the operator and miss all five automated metrics.

Counts below are before → after. Divide by the group size for recall. MRR is mean reciprocal rank with a miss worth zero. Quotes stop at twelve.

#### All 240 positive searches

| Target | First | Top 3 | Top 5 | Top 12 | MRR |
|---|---:|---:|---:|---:|---:|
| Story | 59 → 87 | 92 → 107 | 109 → 121 | 127 → 135 | 0.335 → 0.420 |
| Tape | 61 → 90 | 96 → 111 | 114 → 125 | 133 → 140 | 0.348 → 0.435 |
| Paragraph | 25 → 63 | 43 → 75 | 51 → 82 | 66 → 98 | 0.154 → 0.301 |
| Sentence | 14 → 47 | 28 → 56 | 31 → 59 | 42 → 69 | 0.095 → 0.222 |
| Screen | 18 → 56 | 33 → 65 | 37 → 68 | 50 → 81 | 0.116 → 0.261 |

#### Reserved 90

| Target | First | Top 3 | Top 5 | Top 12 | MRR |
|---|---:|---:|---:|---:|---:|
| Story | 26 → 33 | 37 → 40 | 46 → 47 | 49 → 50 | 0.372 → 0.420 |
| Tape | 26 → 34 | 38 → 41 | 47 → 48 | 49 → 50 | 0.376 → 0.429 |
| Paragraph | 11 → 23 | 17 → 28 | 21 → 32 | 25 → 35 | 0.170 → 0.297 |
| Sentence | 5 → 18 | 9 → 20 | 12 → 22 | 15 → 23 | 0.090 → 0.217 |
| Screen | 7 → 21 | 11 → 23 | 14 → 25 | 18 → 28 | 0.113 → 0.253 |

#### Stricter 78

| Target | First | Top 3 | Top 5 | Top 12 | MRR |
|---|---:|---:|---:|---:|---:|
| Story | 21 → 27 | 30 → 33 | 39 → 40 | 42 → 43 | 0.355 → 0.404 |
| Tape | 21 → 28 | 31 → 34 | 40 → 41 | 42 → 43 | 0.359 → 0.414 |
| Paragraph | 10 → 18 | 14 → 22 | 18 → 26 | 20 → 29 | 0.167 → 0.272 |
| Sentence | 5 → 15 | 7 → 16 | 10 → 18 | 11 → 19 | 0.088 → 0.206 |
| Screen | 7 → 16 | 9 → 17 | 12 → 19 | 14 → 22 | 0.115 → 0.221 |

The 120 clue searches improved from 55 to 83 source stories first, 106 to 111 in twelve. The 120 paraphrases stayed at **4 first**, with 21 → 24 in twelve. Exact paragraphs first for paraphrases stayed at one. Most of the gain is in placing an already findable incident earlier and locating its payoff.

### Blind first-result review

Two independent reviewers saw shuffled, build-blind query, source and candidate paragraphs. They counted an identifiable retelling even on another tape. They judged each distinct non-target first result once, with 31 of 234 judged by both. The reviewers agreed on all 31. Exact target paragraphs count automatically. A shared subject or an uncertain reading gets no credit. This measures whether the returned paragraph itself identifies the event. The operator initially sees a shorter preview.

| Judgment | #260 | Context |
|---|---:|---:|
| Exact target | 25 | 63 |
| Other recognizable paragraph | 108 | 81 |
| Uncertain | 4 | 2 |
| Unrelated | 103 | 94 |
| Recognizable total | 133 | 144 |
| Recognizable on reserved 90 | 47 | 50 |
| Recognizable on stricter 78 | 40 | 43 |

Twelve newly recognizable results and one lost retelling account for the net eleven. All eleven net gains were clue searches (105 → 116). Reworded queries stayed at 28 of 120. The lost retelling was “Pettigrew radio beatnik wait for returns”. The new first hit on the requested tape precedes the annotated incident. The old first hit on a different tape identified it.

### False positives, duplicates and typing

All 30 cross-tape composites and all 20 same-tape topic changes returned suggestions on **both** builds. The latter were written independently after code review to test accidental joins. Twelve are consecutive paragraph pairs. Treat any suggestion as a false positive for the composite, even when it correctly identifies one half. Five first rows changed, all on the same-tape challenge. The score cannot reliably detect a change of subject. A result is a lead for verification.

Across 290 result lists there were no repeated paragraph IDs or identical paragraph texts within a list. Distinct rows within three ordinals of an earlier result on the same tape rose from 147 of 2,791 to 200 of 2,896. Searches returning multiple paragraphs within the annotated incident rose from 41 to 68. These can be useful choices or redundant results. This count does not identify all cross-tape repetitions.

On 48 complete typing sequences (2,530 nonfinal prefixes), 27 → 28 reached the story in twelve. Median keys to visibility stayed at ten. The p95 rose from 25 to 41 as one more search succeeded at key 41. Among previously successful sequences, none took more keys. The first result changed on 495 → 531 transitions (19.6% → 21.0%). Visible stories dropped out 16 → 20 times. The renderer still debounces at 45 ms. This test includes every prefix whether it would be dispatched or not.

## Which approaches helped

The following are independent development experiments on the same 150 searches. Each comparison holds its own candidate rules fixed. Offline experiments without the live phrase and candidate limits are directional.

| Trial | Source stories first | Finding |
|---|---:|---|
| Single paragraph, 80 words | 35 | Independent lexical scorer |
| Fixed 2, 3, 5, 7, 11 paragraphs | 47, 54, 55, 56, 56 | Little gain past five. Top-12 count fell from 94 at five to 90 at eleven. |
| Five paragraphs, 400 words, distance divided by 150, 500, 1,000, 1,200 in the penalty | 43, 56, 61, 62 | Gentle decay did better than the prior short-span penalty. |
| Independent grouping prototype with decay | 57 | Discourse-start penalty 55, low neighboring vocabulary overlap 55, both 52. |
| Boost similar tellings on other tapes | 57 | Two gains and two losses. The first twelve included one more target. |
| Local vectors alone | 16 | Only four first on paraphrases. 45 source hits in twelve overall. |

With the five-paragraph distance scorer, selecting the paragraph with the greatest local clue weight got 24 exact paragraphs first. The latest matched query clue got 51, and the last contributing paragraph 52. On the 48 development searches targeting a non-final paragraph, the corresponding counts were 9, 14 and 12. Hard suppression of neighboring results lost 22 exact top-12 hits. We retained alternate paragraphs.

The local vector trial used the Mac's built-in English 300-dimensional word vectors. It averaged rarity-weighted words, mixed in each adjacent paragraph at 0.65, normalized and scanned all 210,281 vectors by cosine. About 241 MiB of float vectors and a 3.94 ms median scan would be additional costs in a hybrid. Twelve development targets in its first twelve were missing from the baseline twelve. That complementary signal merits further work if paraphrase recall is the priority. A separate 512-dimensional sentence model took 28.9 seconds just to encode the first 1,000 paragraphs. We stopped that indexing trial. Its retrieval quality is unknown.

A fixed list of 198 synonym or related-word groups and local word-vector neighbors were tested separately. With the previous fallback, 0.65-weight synonym expansion moved top-12 source hits from 78 to 81 and left first hits at 33. Nearest words yielded 32 first. In combination with an intermediate window ranker, the same expansions moved 55 first to 55 and 56 respectively, but both reduced exact paragraph firsts from 41 to 40. The nearby word for “puppy” can be “kitten”. The gain did not justify the ambiguity, maintenance or platform dependency.

The first integrated window trial found 59 development sources first but lowered 43 paragraph or tape ranks on the previous 180 stories. Promoting one result on raw evidence alone still lost 24. The coverage and margin checks reduced that to zero. Code review prompted regression tests for tape boundaries exhausting the shortlist, long paragraphs hiding adjacent matches, and later repetitions stealing a screen. The final rerun preserved the blinded first results on all 240 positive searches.

## Regressions and previous benchmarks

All four #260 suites ran against the same snapshot before and after. No recorded paragraph or tape rank fell across the **5,129 finished searches and 1,475 prefixes**. No new target required title expansion. The original 64 typing sequences still reached 61 targets, median ten keys, with a 20.6% first-result change rate. The old suites do not annotate target sentences or screens.

| Suite | First | Top 3 | Top 5 | Top 12 | MRR |
|---|---:|---:|---:|---:|---:|
| Original 3,414, unchanged | 84.7% | 90.2% | 91.7% | 93.7% | .877 |
| Memory 774, unchanged | 71.1% | 78.0% | 82.4% | 88.9% | .760 |
| Confirmation 761, unchanged | 72.5% | 79.2% | 83.0% | 88.8% | .771 |
| Stories 180 | 27.8 → 28.3% | 40.0 → 40.6% | 46.1 → 46.7% | 51.1 → 52.2% | .349 → .355 |

Five of the 180 first results changed. Both blind reviewers recognized both versions of the cloak and quarter stories. Of three formerly empty searches, the Ford query found its target and the Sharon lookalike and photographer/hypnosis queries returned unrelated suggestions. Stable known-item ranks can hide additional false positives.

### Every finished positive with a lower rank on any new measure

A dot means unchanged and a dash means absent. A better paragraph can still land at the wrong sentence. The context anchor sometimes follows a detail in the setup instead of the desired line. All thirteen losses were on clue queries.

| Query | Story | Tape | Paragraph | Sentence | Screen |
|---|---:|---:|---:|---:|---:|
| whirl picture Baptist cradle Best | 2 → 1 | 2 → 1 | 2 → 1 | 2 → – | 2 → 1 |
| Lindsay ladies black three squares blue suit | · | · | 1 → 2 | 1 → 2 | 1 → 2 |
| Chicago skeptic rail praying sick baby | · | · | · | 1 → – | 1 → – |
| up start giant David bowlegged armor | 2 → 1 | 2 → 1 | 2 → 1 | 2 → – | 2 → 1 |
| veteran New Albany rainbow in corner | 3 → 4 | 3 → 4 | 7 → 8 | 7 → 8 | 7 → 8 |
| woodchuck binoculars ugly face rattled butter beans | · | · | 1 → 2 | · | · |
| Milltown jaundice Bill Hall Sam suggests specialist x rays | 2 → 1 | 2 → 1 | 8 → 1 | 8 → – | 8 → 1 |
| Pettigrew radio beatnik wait for returns | 2 → 3 | 2 → 1 | – → 9 | · | – → 9 |
| Elder Ryan handshake low battery | 2 → 3 | 2 → 3 | · | · | · |
| Evansville Golden Gloves fighting devil wrestling knots | · | · | 1 → 2 | · | · |
| Jonesboro clothespin boy twenty eight fall epilepsy | 4 → 1 | 4 → 1 | 4 → 5 | 4 → 5 | 4 → 5 |
| Louisville baseball Jonah special fish | · | 2 → 3 | · | · | · |
| Kentucky man doesn't believe in healing lantern one step | 1 → 2 | 1 → 2 | · | · | · |

Forty-four intermediate prefixes lost a rank. These are all affected query IDs and one-based character positions, including spaces. Use the first query in its source row except for e5, which uses the second.

| ID | Keys | Loss |
|---|---|---|
| e5 | 31–37 | Story and tape 11 → 12 |
| e10 | 33–37 | Story and tape 1 → 2 |
| e15 | 21–27, 29–32 | Story and tape down one each |
| e35 | 28–31, 33–36 | Sentence and screen left the results |
| m0 | 22 | Story and tape 1 → 2 |
| m35 | 25, 28–32, 35 | Story and tape down one each |
| l25 | 41–45 | Paragraph 1 → 2 |

The comparison file also lists increased nearby counts, added first-result changes and dropouts, and all changed negative first results (a0, a7, a12, a14, a16). Each run file includes ranks, IDs and elapsed time at each key. A single slower sample is too noisy to attribute to code.

## Latency and live control

Times in milliseconds, #260 → context. Paired warm trials use a priming pass and four alternating measured passes. Cold trials alternate builds on 100 fresh connections per build with a warm OS file cache and JS runtime. The cross-paragraph timing sample uses only the 240 positives, skipping typing prefixes. Use paired timings to estimate cost. Some standalone accuracy runs overlapped the full test suite and other benchmarks.

| Path | Median | p95 | p99 |
|---|---:|---:|---:|
| New searches, warm, 960 per build | 9.27 → 10.03 | 26.36 → 28.05 | 41.15 → 43.91 |
| New searches, cold | 130.37 → 132.08 | 147.45 → 151.44 | 156.60 → 159.33 |
| Prior 180 stories, warm, 720 per build | 11.29 → 12.09 | 25.40 → 26.69 | 31.38 → 32.82 |
| Original exact searches, cold | 141.69 → 142.12 | 150.06 → 149.54 | 153.29 → 158.36 |
| Original worker, 120 round trips | 12.03 → 12.03 | 31.62 → 31.45 | 38.25 → 37.88 |
| After session write, 12 trials | 31.14 → 31.04 | 32.42 → 31.83 | 32.42 → 31.83 |
| Original Electron input to layout | 76.8 → 76.6 | 101.7 → 100.0 | 103.2 → 102.6 |
| Original concurrent control ping | 0.1 → 0.1 | 0.3 → 0.3 | 1.2 → 1.7 |
| Context Electron input to layout | 66.4 → 67.2 | 82.2 → 85.4 | 88.2 → 90.1 |
| Context concurrent control ping | 0.1 → 0.1 | 0.4 → 0.4 | 2.1 → 1.2 |

The hidden Electron fixture uses the actual rail and search worker with a minimal bridge, ten phrases repeated ten times per workload. The longest control ping during the context fixture rose from 3.5 to 7.4 ms. These are responsiveness proxies with no physical projector, compositor paint or real take. At 90 ms per key both original worker runs had four late replies in 61. Main-loop p99 intervals measured at 2 ms were 2.66 → 2.76 ms. Worker harness peak RSS including parent was 220.8 → 184.7 MiB. RSS depends on GC and host load. The new mask itself adds about 0.8 MiB on this snapshot.

A second standalone run without concurrent builds or tests reproduced all result IDs and ranks, including every prefix. Across the 290 finished searches its median, p95 and p99 were 9.00 → 9.99, 27.95 → 29.36 and 44.03 → 45.82 ms. Prefix times were 6.05 → 6.32, 15.33 → 16.33 and 26.12 → 27.41 ms. Peak RSS was 238.1 → 237.7 MiB.

## Reproduction

Use the temporary directory, Electron Node helper, isolated snapshot and `bundleSearch` function from [the #260 instructions](message-search.md#reproduce-on-macos). In a fresh directory, substitute the following for the old baseline extraction and benchmark runs. Keep raw files local. Never use a service database.

```sh
git archive b4fc3d5 src | tar -x -C "$D"
bundleSearch "$D/src" "$D/before"
bundleSearch src "$D/after"
"$B" scripts/bench-message-context.mjs --bundle --platform=node --packages=external --outfile="$D/context.cjs"
for v in before after; do
  electronNode "$D/context.cjs" run "$DB" "$D/$v/messagesRepo.js" "$D/cross-$v.json"
done
electronNode "$D/context.cjs" compare "$D/cross-before.json" "$D/cross-after.json" "$D/cross-final.json"
electronNode --expose-gc "$D/context.cjs" timing "$DB" "$D/before/messagesRepo.js" "$D/after/messagesRepo.js" "$D/paired-context.json"
node scripts/bench-message-ui.cjs "$DB" "$D/before" "$D/src" --context
node scripts/bench-message-ui.cjs "$DB" "$D/after" src --context
```

For the older suites, use the same before/after bundles with the existing generate, memory, stories, run, cold, worker and UI commands. Use 45 ms in both worker runs and `--paged-before` on each comparison. Run the UI commands again without `--context` for the prior inputs.

The context runner accepts `--dev` after the output path to skip reserved cases and typing. The positive fixture columns are source tag, family, split, description, tape ID, inclusive ordinal range, target ordinal, sentence index, source fingerprint, clue query and paraphrase. Negative rows instead store two tape/ordinal pairs, null, fingerprint and mixed query. Indices start at zero. Fingerprints cover the original text of the full excerpt or both negative sources. The loader rejects changed text, repeated queries and split families.

In the summary, each target array gives counts at 1, 3, 5 and 12 followed by MRR. In run files, `wantedSentence` and `wantedScreen` are zero-based indices. Result and regression ranks are one-based, with zero for a miss. Regression vectors run in story, tape, paragraph, sentence, screen order. Timing arrays give median, p95 and p99. To replicate the subjective assessment, pool distinct non-target first results by query, shuffle, and show reviewers only the intended excerpt, query and candidate paragraph. Do not show build or ranking.
