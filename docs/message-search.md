# Message search evaluation

See the [cross-paragraph investigation](message-context-search.md) for the follow-up to #260. The comparisons below describe the earlier single-paragraph builds.

## Using the rail

Search a title or type a number such as `63-0324E`, `630324e`, or `March 24, 1963 evening`. A date without a session can match multiple tapes. Append a quote or a printed label such as `63-0324E ¶76`. Select a tape title to clear the field and start typing a new search within that tape. Within a tape, `76`, `#76`, or an imported label like `E-1` looks up the label directly. Clear the tape chip to search outside that tape.

The initial list has up to three tapes alongside quotes, or twelve tapes without quotes. **Show more tapes** reveals twelve more at a time. The first quote starts highlighted. Use ↑/↓ to move, Enter to cue or queue, and Enter again to take the cued or queued result. Shift+Enter and double-click take directly. After taking a tape, use the arrow keys to move through its paragraphs. Selecting a long quote goes to the screen with the match, leaving the paragraph and its sentence picker intact. **+ Add** saves the whole paragraph by default. Pick sentences in the center to save an excerpt.

To schedule paragraphs 20 through 30 together, click ¶20 in the right sidebar, Shift-click ¶30, then click **+ Add ¶20–30**. Shift-click again to change the endpoint, or press Escape to cancel the selection. Selecting the saved row highlights the full range and brings ¶20 to the top of the sidebar. **Next** and **Previous** step through each screen of a long paragraph before moving on. You can keep reading beyond either end of the range.

When ¶1 is live, selecting a search hit for ¶30 on the same tape queues it and leaves ¶1 on screen. Shift-click ¶20 to select ¶20–30, then press Enter to start at ¶20. If you delete a queued schedule row, Undo restores the row. Select it again to queue it.

## Corpus and method

The installed Mac database contained no tapes. Helm's own installer downloaded and parsed all 1,206 available transcripts into a separate temporary database. The read-only benchmark snapshot contained 210,281 paragraphs and as many indexed rows, spanning 1947–1965. The corpus, generated query files and raw timings stay outside Git. No live presentation or production database was used.

Baseline was `2791537` after #259. Both versions used the same snapshot, Electron Node runtime, native SQLite binding, query order and target IDs. A known-item search succeeds when it returns the source tape or the specific source paragraph. This can penalize equally valid repetitions. The set mixes operator-style lookups with seeded excerpts and artificial errors. It measures retrieval, not the distribution of real service requests.

* 2,852 development cases plus 562 independently generated cases from every fifth tape in ID order. The generator reserves those tapes before development sampling. Both sets search the whole index. The held-out results were inspected during validation and rerun after review. No training or per-query exceptions.
* 829 tape lookups and 2,585 paragraph targets. There were 34 cases from the 1940s, 1,941 from the 1950s and 1,439 from the 1960s. The tape or paragraph target is fixed even for an ambiguous query. Twenty-six bare refrains have deliberately arbitrary targets.
* The 64 typing sequences add 1,475 nonfinal prefixes, including spaces. Every prefix is evaluated in order, irrespective of debounce. The worker test separately times actual scheduling at 90 ms per key.
* MRR uses reciprocal rank, with zero for missing targets. Quotes have a hard 12-row ceiling. Tape rank uses the full ordered tape list. Initial availability counts rows accessible without expanding the tape list, including scrolling. It makes no assumption about monitor height. The original rail mounted all tape matches.

## Finding a story from remembered details

This round compares the previous quote search (`df7d270`) with the story fallback. Try ordinary searches such as “educated engineer train no steam for the whistle” or “vision government monster metal fingers”. Actual transcript words are highlighted. A result still represents a single original paragraph. Review the text and tape before taking it live.

### Independent story benchmark

Three agents each read anecdotes in a different third of the installed tapes, then wrote 60 search queries without consulting the ranker. The 180 targets are from 180 distinct tapes and exclude prior target paragraphs and queries. No query copied a contiguous three-word sequence from its source after normalization. The agents chose their own examples, so the mix may differ from a live service. These are simulated operator searches.

We used the first 120 cases for development and reserved the third author's 60 until the first ranking trial was selected. After that test, code review prompted changes to scope, clue handling, screen selection and the number of previous wording hits retained. The final rerun returned identical first results to the frozen trial for all 180 searches. The strict metric counts only the specified paragraph, even for repeated stories.

| Previous → new | n | Tape first | Paragraph first | Top 3 | Top 5 | Top 12 | MRR |
|---|---:|---:|---:|---:|---:|---:|---:|
| All stories | 180 | 7.8 → 28.3 | 7.2 → 27.8 | 10.0 → 40.0 | 12.8 → 46.1 | 15.6 → 51.1 | .092 → .349 |
| Held-out author | 60 | 5.0 → 33.3 | 5.0 → 31.7 | 6.7 → 45.0 | 10.0 → 50.0 | 10.0 → 53.3 | .063 → .390 |

**Did the first paragraph tell the right story?** A different agent from the query author judged each non-target first result against the source and query without knowing which build returned it. Identical results were judged once. An exact source counts automatically. Unclear cases get no credit. One reviewer per query makes this a supplementary, subjective measure.

| First result | Previous | New |
|---|---:|---:|
| Target paragraph | 13 | 50 |
| Same incident, different paragraph | 36 | 60 |
| Unclear | 12 | 11 |
| Different incident | 66 | 56 |
| Empty | 53 | 3 |

Recognizable stories rose from **49 to 110 of 180**, including **19 to 40 of 60** on the reserved set. Of 53 previously empty searches, 33 found the right incident, 15 returned a different incident, two were unclear and three stayed empty. Raising the minimum score to 12 in a development simulation reduced wrong first hits from 38 to 36 but lost nine top-12 targets. The broader setting retains useful results while requiring the operator to verify the match.

### Changes and limits

* Normal quote search still runs first. A best score under 4.5 per token on a query with at least three settled words permits a second pass. Literal and strong phrase matches keep their order. Global title-only results stay intact. In a selected tape, an unrelated title cannot block the story search.
* Several paraphrases missed the existing candidate cutoff altogether. Others reached the ranker but failed the short window or the order requirement. The extra pass reuses the cached SQLite posting lists and score buffers. It looks for two or more distinct, uncommon words or inflections, without approximate spellings or open prefixes. Repeating one clue earns no extra weight.
* Rarity-weighted clues can occur in either order within 80 words, with closer clues favored. A 40-row global cap limits the extra text fetch. A cap of 12 lost two development targets from the top 12, while 40 retained the same count as 60. A tie at the cap can still exclude a later row. Scoped searches use the already loaded paragraphs. No new index, network request or language model is needed.
* A strong story match can move ahead of a weak wording match. If they nearly agree on the first paragraph, keep the wording order. Reserve places for the first three wording hits among repeated tellings. The preview uses the strongest cluster within the screen picker's word budget. Worker scheduling, IPC payload shape and live commands are unchanged.
* The first prototype took 12.9 ms at median versus 10.6 on the 120-query development sample. Reusing buffers, preparing query text once, rejecting impossible edit lengths early and scoring only new fallback rows brought the development median back to about 10.6 ms.

There were 69 improved paragraph ranks and no lower paragraph ranks on the 180 stories. Two tape ranks fell. For “found the gray squirrel hidden under leaves”, tape 59-1115 fell from first to fourth while its target paragraph entered at fourth. For “bedtime vision gray haired mother on the phone”, tape 54-1219E fell from third to eighth and the target remained absent. In the separate blind assessment, “women left the laundry to hear Jesus preach by the water” lost a recognizable retelling. The original 4,949 finished queries and 1,475 prefixes had no paragraph or tape rank losses. The original 11 manually phrased searches rose from 3 to 5 first and 7 to 8 visible.

A story told with entirely different words, one identifying detail, or clues spread across paragraphs remains difficult. The system cannot infer meaning from a description without shared vocabulary. A familiar detail can also point to a different telling or an unrelated event.

### Story search timing

Milliseconds, previous → new. The 180-story standalone run was unusually slow on the new build. To separate ordering and host load from code cost, the paired trial used one warm-up pass, then four measured passes, alternating which build ran first per query and round. Both used independent repositories on the same read-only connection. The paired mean was 11.68 → 11.64 ms. Small timing differences should be treated as measurement noise.

| Path | Median | p95 | p99 |
|---|---:|---:|---:|
| Paired stories, 720 per build | 11.12 → 11.17 | 23.88 → 24.39 | 31.68 → 30.28 |
| Standalone stories, 180 per build | 10.79 → 13.75 | 23.08 → 42.21 | 32.02 → 69.28 |
| Original 3,414 queries | 9.73 → 9.44 | 23.03 → 22.30 | 30.37 → 29.88 |
| Cold connection, 100 per build | 139.97 → 139.87 | 146.21 → 146.82 | 151.71 → 149.20 |
| Worker, 120 round trips | 12.59 → 12.17 | 31.54 → 30.96 | 38.48 → 38.19 |
| Hidden Electron input to layout | 76.2 → 76.8 | 99.3 → 98.6 | 101.1 → 100.3 |
| Concurrent control ping | 0.1 → 0.1 | 0.3 → 0.4 | 1.5 → 1.7 |

Worker harness peak RSS measured 216.8 → 185.1 MiB. Three of 61 worker replies arrived after the next key, previously one. Across the separate 64 typing sequences, the median time to visibility in keystrokes stayed at 10 and the top result changed on 20.6% of transitions in both builds. The UI fixture runs without a live output.

## Follow-up on the six regressions

The three ranks below are the original search (`2791537`), first pass (`8feb3d0`) and follow-up. Each target reached the scorer in all three versions. Inspection of the matching spans and competing paragraphs pointed to ranking. The follow-up keeps the index, candidate limits, worker, IPC and presentation commands unchanged.

| Query | Target | Ranks | What changed |
|---|---|---|---|
| just do believe tht that feeling | 53-1108E ¶39 | 1 → 4 → 1 | A later repetition cut off “just do”. A three-word margin recovers the beginning despite the gap and misspelling. |
| died for the truth this holy ghost | 56-0401M ¶138 | 2 → 5 → 5 | There are 16 verbatim matches across 11 tapes. The original window undercounted some exact phrases. Four shorter exact paragraphs now precede this one. Keep the consistent tie order. |
| believe every word bible | 64-0311 ¶39 | 8 → absent → 7 | An earlier “Bible” let the window stop before the one after “in the”. The margin restores the full sequence. |
| name of the god jesus now my | 50-0409 ¶31 | 1 → 4 → 1 | One substitution for “Lord” now beats a distant chain of the query words. |
| a time when wont there be one stone | 57-0818 ¶72 | 1 → 2 → 1 | “There won’t” is a single adjacent reversal. The old score preferred two partial repetitions. |
| saying thank the god and believe with | 59-1120 ¶135 | 2 → 3 → 1 | Substituting one word for “Lord” preserves the surrounding phrase. A longer interruption costs more. |

Prefixing each search with its tape number returned the intended paragraph first in all six cases. For the repeated lyric, try `56-0401M died for the truth this holy ghost`.

### Ranking and screen selection

* A bounded weighted alignment replaces the window's longest common subsequence. Matching a word advances both sequences. A substitution earns zero and an adjacent reversal of two literal words pays one penalty. Extra transcript words cost more when the query includes short connecting words. This preserves room for omitted words in keyword searches. Extending alignment a full query length on either side improved several queries but demoted two other original targets. The smaller margin, with more weight on alignment, kept both.
* The previous longest fuzzy run could outweigh a distinctive word. Balancing it against rarity-weighted coverage and alignment raised first-place hits on the 69 exploratory refrain-plus-clue cases from 56 in the first alignment trial to 63, compared with 59 in the first pass.
* For two substantial words, find the closest pair using each word's best spelling and use that occurrence in the preview. Keep exact phrases first. Let BM25 order small gaps together, with a cost for reversed words. On a separate 965-query development trial, ordering by every additional word lost 57 previously better paragraph ranks. A broad close-match band lost none in that trial. A further 648-pair check with gaps and reversals found a narrower band reduced first-place hits from 103 to 97.
* Two independent reviews identified incomplete repetitions on earlier screens and a fuzzy pair overriding a better spelling. Regression tests now cover both. The preview can look back for a missing first word, while a duplicate pair just before the winning window cannot pull the cue onto an earlier screen.

### Follow-up results

The first pass and follow-up searched the same read-only snapshot. The original 3,414 finished queries gained 37 target ranks and lost none. Against the original search, 775 improved and the repeated lyric fell. Four intermediate prefixes of “my wife see said you are i” (lengths 16–19) fell from fourth to sixth versus the first pass. Median keys to the top 12 stayed at 10. The first result changed on 20.6% of transitions, previously 21.0%.

An independent generator supplied 774 additional searches. We used those results to refine the ranking, then checked 761 more queries on different paragraphs from the same reserved tapes. The second sample was inspected during final validation and rerun after review. The samples share generation rules. They are synthetic known-item trials, including 11 manually phrased searches in the first sample. Both sets exclude the earlier queries and targets. The last four rows below are subsets of the combined 1,535, with scoped, session and manual cases also contributing to the overall figures.

| First pass → follow-up | n | Tape first | Target first | Top 3 | Top 5 | Top 12 | MRR |
|---|---:|---:|---:|---:|---:|---:|---:|
| Original query set | 3,414 | 84.7 → 85.3 | 84.1 → 84.7 | 89.9 → 90.2 | 91.6 → 91.7 | 93.6 → 93.7 | .873 → .877 |
| Exploratory | 774 | 65.1 → 70.8 | 64.9 → 70.7 | 71.8 → 77.8 | 75.8 → 82.2 | 82.4 → 88.6 | .697 → .757 |
| Confirmation | 761 | 66.5 → 73.1 | 66.0 → 72.5 | 74.2 → 79.2 | 77.0 → 83.0 | 82.4 → 88.8 | .707 → .771 |
| Combined additional | 1,535 | 65.8 → 71.9 | 65.4 → 71.6 | 73.0 → 78.5 | 76.4 → 82.6 | 82.4 → 88.7 | .702 → .764 |
| Two words with a gap, including typos | 478 | 19.9 → 33.1 | 19.2 → 32.6 | 31.0 → 45.0 | 37.0 → 54.4 | 50.0 → 68.2 | .272 → .420 |
| Keywords | 227 | 66.5 → 76.7 | 66.1 → 76.2 | 80.2 → 85.0 | 85.5 → 88.5 | 93.4 → 96.0 | .745 → .819 |
| Refrain plus distinctive clue | 131 | 84.7 → 90.1 | 84.7 → 90.1 | 90.8 → 95.4 | 93.1 → 96.9 | 95.4 → 97.7 | .880 → .927 |
| Longer quote with gaps and spelling or wording changes | 476 | 92.0 → 92.2 | 92.0 → 92.2 | 95.6 → 95.6 | 97.3 → 97.3 | 98.7 → 98.9 | .942 → .944 |

Six additional paragraph targets fell. “Performed thing” left the top 12 from sixth, and five moved down one place. Five other queries lost tape rank only, including two where the intended paragraph moved up. The comparison files list both ranks. Loosely paraphrased stories remain difficult. Only 3 of the 11 manual targets ranked first and 7 appeared, unchanged. Related stories often have more literal overlap than the selected source. Words separated by much of a paragraph can also exceed the local window.

### Follow-up timings

Milliseconds, first pass → follow-up. Small differences vary with host load.

| Path | Median | p95 | p99 |
|---|---:|---:|---:|
| Cold connection, 100 alternating trials | 137.4 → 137.8 | 145.9 → 144.3 | 148.2 → 149.2 |
| Warm original set | 10.13 → 9.73 | 23.95 → 23.03 | 32.34 → 30.37 |
| Typing prefixes | 8.16 → 7.76 | 20.94 → 19.71 | 44.46 → 43.03 |
| Additional quote searches | 7.90 → 8.13 | 20.89 → 21.04 | 25.55 → 25.80 |
| Worker round trip | 12.77 → 12.59 | 32.59 → 31.54 | 39.23 → 38.48 |
| Hidden Electron input to layout | 76.9 → 76.2 | 101.6 → 99.3 | 107.0 → 101.1 |
| Control IPC ping | 0.1 → 0.1 | 0.3 → 0.3 | 1.5 → 1.5 |

The worker harness peak rose from 211.1 to 216.8 MiB. The original-set repository harness peak went from 263.6 to 252.7 MiB. One of 61 worker replies arrived after the next key, previously four. The longest control ping was 9.4 ms, previously 2.9 ms. The hidden fixture does not drive a live output.

## First pass design

The original FTS5 design already combined BM25 on selective short queries with rarity-weighted posting lists, phrase pairs, NEAR and best-window scoring for longer queries. Keep that structure. A broad OR across common terms is expensive, and ranking an entire paragraph rewards very long transcripts with scattered words. Narrowing the common-phrase fallback to the first unranked slice lost four known paragraphs in a full trial, so that fallback retains BM25.

* Parse numeric identifiers before fuzzy title scoring. Reuse title tokens and term distances. A title no longer supplies words missing from the quote itself. An explicit tape and a chip must agree. Printed labels use the stored label, independent of the zero-based ordinal.
* Give a literal phrase its own tier. The previous scorer could reject “he is risen” for lack of two substantial words or rank a shorter sound-alike above a verbatim occurrence. Probe a short final word literally without expanding its prefix. In full-library checks this recovered all nine “God bless us” paragraphs and the first twelve matches for “I am he”.
* Retain the original local window and rarity weights. Count literal neighbors and use a weighted longest common subsequence within the window. A token advances only one position. In 1,448 development cases, this and limited recovery of dropped final letters raised first-place hits from 1,243 to 1,263 and MRR from .890 to .900. Contraction alternatives are phrase lookups. Bounded edits include adjacent swaps. A failed short lookup retries with vocabulary alternatives while still requiring all terms.
* Cache bounded posting lists by library revision. A session write previously dropped the vocabulary. Returning one JSON array of IDs instead of individual JS objects took 8–10 ms versus 20–27 ms for 170,777 postings in a partial-library trial. Keep broad sampling for common words. Repeating a multi-prefix fallback across 20 slices cost about 388 ms on one miss, so that fallback reads one bounded slice on broad hits.
* Keep the worker on a single read snapshot. A concurrent replacement stress test saw inconsistent title and paragraph revisions in 500/500 baseline searches and 0/500 with the transaction. Search takes priority over notes imports. Worker loss gets one retry, then an explicit error. A failed worker cannot shift full-library scoring onto the presentation process.
* The preview and screen share the match offset and spellings. A phrase across a screen boundary uses the screen with more matching words. Superseded replies, repeats and modal interactions are guarded. A cross-tape fetch disarms Go live and validates the chosen text before cue or take. An old queued quote cannot override a newly selected tape.

## First pass comparison

Each cell shows the baseline followed by the candidate. Percentages are rounded to one decimal place. For a paragraph task, the tape metric checks the source of the first quote. For a tape task, it checks the first tape row.

| Target | n | Tape first | Target first | Top 3 | Top 5 | Top 12 | Initial availability | MRR |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| All | 3,414 | 64.8 → 84.7 | 63.8 → 84.1 | 70.4 → 89.9 | 72.5 → 91.6 | 74.8 → 93.6 | 74.8 → 92.4 | .675 → .873 |
| Tape | 829 | 47.6 → 85.2 | 47.6 → 85.2 | 55.7 → 94.7 | 58.4 → 97.3 | 60.7 → 99.6 | 61.0 → 94.7 | .522 → .904 |
| Paragraph | 2,585 | 70.3 → 84.5 | 68.9 → 83.7 | 75.1 → 88.4 | 77.0 → 89.7 | 79.3 → 91.6 | 79.3 → 91.6 | .724 → .863 |
| Held-out | 562 | 59.1 → 80.6 | 55.2 → 77.4 | 63.5 → 85.1 | 66.5 → 87.9 | 68.9 → 89.7 | 69.0 → 88.1 | .599 → .817 |

Direct lookups account for much of the change. Excluding paragraph references and tape-prefixed quotes, 2,135 text queries improved from **76.6% to 80.3%** first and **88.6% to 89.8%** top 12. Among the 1,765 of those without a scope chip, first place rose from 72.7% to 77.2%.

| Query group | n | First before | First after |
|---|---:|---:|---:|
| Standard tape number | 145 | 100% | 100% |
| Compact number | 145 | 0% | 100% |
| Date | 145 | 0% | 97.9% |
| Full title | 129 | 71.3% | 71.3% |
| Partial title | 133 | 47.4% | 64.7% |
| Title typo | 132 | 72.0% | 72.7% |
| Printed references, scoped or with tape | 289 | 0% | 100% |
| Tape plus quote | 161 | 91.3% | 100% |
| Exact excerpt | 182 | 93.4% | 93.4% |
| Omission | 183 | 83.6% | 90.2% |
| Substitution | 183 | 69.9% | 78.7% |
| Swapped words | 183 | 88.0% | 90.2% |
| Typo | 183 | 90.7% | 91.3% |
| Unfinished | 183 | 62.3% | 66.7% |
| Keywords | 161 | 75.2% | 84.5% |
| Different grammatical form | 22 | 63.6% | 77.3% |
| Contraction | 22 | 63.6% | 100% |
| Long paragraph | 22 | 81.8% | 81.8% |
| Refrain with unique continuation | 26 | 96.2% | 100% |
| Refrain with an omission | 26 | 69.2% | 73.1% |
| Refrain with a typo | 26 | 92.3% | 92.3% |
| Bare refrain, arbitrary target | 26 | 0% | 0% |
| Two-word excerpt | 155 | 12.3% | 12.9% |
| Short typo | 22 | 0% | 22.7% |

### Regressions and limits

754 finished targets improved and six fell. The table lists all six. Eleven more prefix steps lost rank for the paragraph or tape. The comparison script emits every one with its original query, prefix length, target and ranks. Zero denotes absence. Separately, 42 previously available titles now require **Show more tapes** (10 titles, 21 partial titles, 11 title typos), as do 52 prefix steps. This buys a shorter path to quote rows for broad queries. Expansion is available by Tab and Enter. The hidden list and ranking changes are separate measures.

| Query | Target | Rank | Split |
|---|---|---:|---|
| just do believe tht that feeling | 53-1108E ¶39 | 1 → 4 | Development |
| died for the truth this holy ghost | 56-0401M ¶138 | 2 → 5 | Development |
| believe every word bible | 64-0311 ¶39 | 8 → absent | Development |
| name of the god jesus now my | 50-0409 ¶31 | 1 → 4 | Held-out |
| a time when wont there be one stone | 57-0818 ¶72 | 1 → 2 | Held-out |
| saying thank the god and believe with | 59-1120 ¶135 | 2 → 3 | Held-out |

The verbatim loss is a repeated line, with four other literal occurrences ahead. Common short phrases remain weak at identifying a particular source. Adding context or a tape number helps. The candidate cap still excludes plausible paragraphs, especially for common words. Typo recovery uses limited spelling groups and a small contraction dictionary. The approximate scorer uses at most the first 30 normalized tokens. Results are local to one paragraph.

### Timing and typing

Times in milliseconds. The cold trial alternated 100 fresh connections and repositories per build, with a warm OS cache and JS process. Use the dedicated cold run for quantiles. The ten preliminary cold samples in each warm run are a diagnostic only. Results vary with disk and CPU load.

| Path | Median | p95 | p99 |
|---|---:|---:|---:|
| Cold connection through first search | 151.9 → 140.6 | 162.0 → 148.3 | 166.2 → 156.1 |
| Warm repository, 3,414 queries | 17.0 → 10.1 | 35.1 → 24.0 | 47.6 → 32.3 |
| Prefix repository, 1,475 queries | 10.8 → 8.2 | 31.4 → 20.9 | 43.6 → 44.5 |
| Worker round trip, 120 searches | 22.5 → 12.8 | 45.9 → 32.6 | 52.3 → 39.2 |
| Search after session write, 12 trials | 168.5 → 32.7 | 175.6 → 33.0 | 175.6 → 33.0 |
| Electron input to dispatch | 77.0 → 50.3 | 81.2 → 54.6 | 82.2 → 56.0 |
| Renderer IPC overhead | 0.20 → 0.24 | 0.45 → 0.41 | 0.64 → 0.48 |
| Reply to layout | 2.7 → 2.2 | 6.6 → 2.9 | 8.0 → 3.2 |
| Electron input to layout | 119.1 → 76.9 | 139.8 → 101.6 | 146.6 → 107.0 |
| Concurrent control IPC ping | 0.1 → 0.1 | 0.3 → 0.3 | 2.7 → 1.5 |

The slowest finished query increased from 108.2 to 122.9 ms. Some common-word fallbacks still need BM25. In a single run 175 queries took longer, including useful new searches that previously returned nothing. Individual timing deltas include measurement noise. Peak RSS of the worker harness including its parent fell from 261.8 to 211.1 MiB. The repository harness including ten cold starts peaked at 270.9 and 263.6 MiB, respectively.

The intended item reached the top 12 in 51 → 61 of 64 typing sequences. Among successes, median keys to first appearance improved from 11 to 10 and p95 from 30 to 25. Initial availability without expansion reached 53 → 60 sequences, median 10 keys in both. The first result changed on 21.2% → 21.0% of transitions. A visible top-12 target fell out on 1.6% → 0.5% of all transitions. The 45 ms debounce replaced 70 ms after a 90 ms/key trial. In the final worker run, 25 → 4 of 61 replies arrived after another key. The main event loop sampled at 2 ms had p99 intervals of 2.51 → 2.48 ms.

The hidden Electron fixture measures 100 settled input changes with actual MessageMode, worker and a minimal IPC bridge. The rest of the app, tape load and presentation output are disconnected. The largest result list shrank from 141 to 15 mounted rows. Control pings are a responsiveness proxy. These timings exclude compositor paint, physical display and projector latency.

## Reproduce on macOS

Run from the repository root with the app dependencies installed for Electron. Use an isolated, current-schema snapshot with populated Message FTS tables. The following creates a new workspace under the system temporary directory. To recreate the standard collection, run the optional installer block. It calls the app's rate-limited public source and installer with a new DB. For an existing isolated snapshot, set `DB` to its absolute path instead and skip that block. Never point this at a production database.

```sh
D=$(mktemp -d)
DB="$D/library.db"
ln -s "$PWD/node_modules" "$D/node_modules"
E="$PWD/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
B="$PWD/node_modules/.bin/esbuild"
electronNode() { ELECTRON_RUN_AS_NODE=1 "$E" "$@"; }
```

Optional public collection install in the fresh directory only.

```sh
"$B" src/main/db.ts src/main/messageInstaller.ts src/main/messagesRepo.ts \
  --bundle --platform=node --packages=external --outdir="$D/install"
cat > "$D/install.cjs" <<'JS'
const db = require('./install/db').openDb(__dirname + '/library.db')
const repo = require('./install/messagesRepo').createMessagesRepo(db)
require('./install/messageInstaller').createMessageInstaller(repo, progress => {
  console.log(progress)
  if (progress.phase === 'done' || progress.phase === 'error') {
    console.log(repo.count(), db.prepare('SELECT count(*) FROM paragraphs').get())
    db.close()
    if (progress.phase === 'error') process.exitCode = 1
  }
}).installCorpus()
JS
electronNode "$D/install.cjs"
```

Build the original and current code without switching the working tree. Freeze the query file once, then use it unchanged for both runs. The scripts read the snapshot through read-only connections. The session-write trial makes its own private copy. Keep the outputs private, since they contain query excerpts and local tape IDs.

```sh
git archive 2791537 src | tar -x -C "$D"
bundleSearch() {
  "$B" "$1/main/messagesRepo.ts" "$1/main/messageSearchWorker.ts" "$1/main/messageSearchPool.ts" \
    --bundle --platform=node --packages=external --outdir="$2"
}
bundleSearch "$D/src" "$D/before"
bundleSearch src "$D/after"
benchMessage() { electronNode scripts/bench-message.mjs "$@"; }
benchMessage generate "$DB" "$D/queries.json"
benchMessage run "$DB" "$D/before/messagesRepo.js" "$D/queries.json" "$D/base.json"
benchMessage run "$DB" "$D/after/messagesRepo.js" "$D/queries.json" "$D/new.json"
benchMessage compare "$D/base.json" "$D/new.json" "$D/comparison.json"
electronNode --expose-gc scripts/bench-message.mjs cold "$DB" \
  "$D/before/messagesRepo.js" "$D/after/messagesRepo.js" "$D/queries.json" "$D/cold.json"
electronNode scripts/bench-message-worker.mjs "$DB" "$D/before" 70 > "$D/base-worker.json"
electronNode scripts/bench-message-worker.mjs "$DB" "$D/after" 45 > "$D/new-worker.json"
node scripts/bench-message-ui.cjs "$DB" "$D/before" "$D/src" > "$D/base-ui.json"
node scripts/bench-message-ui.cjs "$DB" "$D/after" > "$D/new-ui.json"
```

Use the paired `comparison.json` for the initial-page metric. It knows which build uses pagination. A standalone run models the current rail. Each latency array lists median, p95, p99 and maximum. The `worse` list gives each target rank and tape rank in that order. The `hidden` list records still-returned items newly behind expansion. A `key` value is the prefix length, otherwise the row is a finished query. Raw per-query and per-prefix times are in the two run files.

To reproduce the follow-up against the first pass, continue in the same shell. The optional final argument to `memory` excludes the first sample and changes the seed. `--paged-before` uses the initial tape limits in both versions.

```sh
mkdir "$D/first"
git archive 8feb3d0 src | tar -x -C "$D/first"
bundleSearch "$D/first/src" "$D/pass1"
benchMessage memory "$DB" "$D/queries.json" "$D/memory.json"
benchMessage memory "$DB" "$D/queries.json" "$D/confirmation.json" "$D/memory.json"
for setName in queries memory confirmation; do
  benchMessage run "$DB" "$D/pass1/messagesRepo.js" "$D/$setName.json" "$D/$setName-first.json"
  benchMessage run "$DB" "$D/after/messagesRepo.js" "$D/$setName.json" "$D/$setName-final.json"
  benchMessage compare "$D/$setName-first.json" "$D/$setName-final.json" "$D/$setName-change.json" --paged-before
done
electronNode --expose-gc scripts/bench-message.mjs cold "$DB" \
  "$D/pass1/messagesRepo.js" "$D/after/messagesRepo.js" "$D/queries.json" "$D/follow-cold.json"
electronNode scripts/bench-message-worker.mjs "$DB" "$D/pass1" 45 > "$D/first-worker.json"
node scripts/bench-message-ui.cjs "$DB" "$D/pass1" "$D/first/src" > "$D/first-ui.json"
```

### Reproducing the story comparison

Continue with the same shell, snapshot and helpers. The story generator checks each indexed paragraph against a saved fingerprint so a revised transcript cannot silently move a target. Each row in `scripts/message-stories.json` is a tape number, zero-based paragraph ordinal, query and fingerprint. The first two batches of 60 are development, the third is held out. For the previous section's comparisons at the historical follow-up revision, use the `priorStory` build below in place of `after`.

```sh
mkdir "$D/preStory"
git archive df7d270 src | tar -x -C "$D/preStory"
bundleSearch "$D/preStory/src" "$D/priorStory"
benchMessage stories "$DB" "$D/stories.json"
for setName in queries memory confirmation stories; do
  benchMessage run "$DB" "$D/priorStory/messagesRepo.js" "$D/$setName.json" "$D/$setName-before-story.json"
  benchMessage run "$DB" "$D/after/messagesRepo.js" "$D/$setName.json" "$D/$setName-after-story.json"
  benchMessage compare "$D/$setName-before-story.json" "$D/$setName-after-story.json" "$D/$setName-story-change.json" --paged-before
done
```

The paired timing script is in the local measurements archive. Put `paired-story.cjs` in the temporary directory with the dependency symlink, then run the following command.

```sh
electronNode "$D/paired-story.cjs" "$DB" "$D/priorStory/messagesRepo.js" "$D/after/messagesRepo.js" "$D/stories.json"
```

The blind assessment is separate from the automatic benchmark. Compare each distinct non-target first result against the query and source paragraph, hiding which build returned it. In the review files, `match` means the target, `Y` another recognizable telling, `U` uncertain, `N` unrelated, and `empty` no result. A zero numeric rank denotes absence.
