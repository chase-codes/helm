# Helm — house rules for agents

## Commit messages
- Keep them short and to the point, while staying clear for human readers and agents.
- Use a concise conventional-commit subject (e.g. `feat(video): …`, `docs(spec): …`); add a body only when it genuinely adds clarity.
- Do NOT add `Co-Authored-By` or `Claude-Session` trailers.

## Testing
- Gate on the mock you're about to clear, never on sibling DOM. A passive effect
  (`useEffect`) can land after the DOM commit a `findByText` resolved on, so
  `findByText(...)` → `mock.mockClear()` → `expect(mock).not.toHaveBeenCalled()`
  is a flake. Use `settleAndClear(mock, ...expectedArgs)` from `src/test/mocks.ts`
  (it awaits the call, then clears). If nothing is expected to fire at mount,
  don't clear at all — flush with `await act(async () => {})` and assert not-called.

## UX grammar
- Operator interactions follow the twelve rules in `docs/ux-grammar.md` (on-air red, stable transport, click cues / double-click takes / Enter commits, undo not confirm, fixed footprints, list kit parity, empty-state invitations, theme tokens only, one keyboard on every page, the preview is the slide, Settings in two lines with one solid button, sizes from the type and corner scale). Read it before adding or changing any operator surface; each rule cites the code that enforces it.

## UX vocabulary
- What operator controls are called (the ten words, ‹ Previous / Next ›, the rail hint sentence, page names) is fixed in `docs/ux-vocabulary.md`. Use those words in any new operator copy; if a word has to change, change that file in the same commit.
