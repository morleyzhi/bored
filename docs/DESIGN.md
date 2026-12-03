# Design rules

1. Remove what the layout already says: no page titles, filters, counts or labels for a state the card's look shows. The one exception is the thin group headers in rule 12.
2. One visual system: every header is the shared HeaderRow, every list is the same row, and spacing and type come from the tokens in `public/style.css`.
3. Hierarchy comes from weight and space, never size: body 14px, titles 15px at weight 600, meta 12px muted.
4. Color carries meaning only: orange means it needs the owner, red means an error, links are blue, and everything else is neutral gray.
5. Controls appear where you act: cards are read-only, and editing happens in the panel.
6. Inputs are always ready: the new-task input is the board's header, the panel's message box gets focus when the panel opens, and focus returns after sending.
7. Familiar patterns: threads read like Slack, inputs look like the message box in a chat app, and keyboard shortcuts follow chat apps (Enter sends, Shift+Enter adds a line, Escape closes).
8. Aligned structure: the board header and the panel header share one height, padding and separator, and one 1px line divides the columns.
9. No decoration: no rounded boxes, drop shadows or double borders. Cards sit flush, and each card draws its own 1px box, overlapping its neighbors' by 1px, so every card has all four lines whatever sits next to it and no line is ever doubled.
10. Hide what is empty: an unset priority, a missing field or an empty subtask list shows nothing.
11. Show state, don't ask about it: sending, failed and unread show up where they happen, as a faded message, a red retry or an orange dot.
12. Order says priority, and thin headers name each group: Needs you, Recent (activity in the last 5 minutes, or the 3 most recently worked on, with a soft neutral tint), In progress, Backlog, then Done. Each header is one 12px label row with a 1px separator, sticky at the top of the board pane, and the next header pushes it off. A group with no tasks has no header.
13. Display rules never rewrite stored state: Recent and unread exist only on screen, and `state` changes only when someone sets it, such as an agent asking with `board-reply --ask`.
14. State is a background, never a border: Needs you is an orange tint, Recent a 4% neutral tint, everything else the page color. Borders are only separators.
15. Hover shades the state color: hover adds 4% ink on top of the card's state tint, so Needs you stays orange-tinted while hovered.
16. The open task's card gets a 4px ink bar on its left edge, drawn as an inset shadow so the text doesn't move. The bar is ink, never orange, and closing the panel clears it.
17. Content lines up on one grid: cards, Done rows, the range row and both headers share 24px side padding, so text forms a single column edge.
18. The unread dot has a 2px ring in its box's background, so it reads on any tint and in dark mode.
19. Done rows have no separators: 10px of padding above and below each row divides them, and they share the cards' hover shade.
20. Dark mode follows the same rules: tints mix from the ink and background tokens, so no color is set twice.
21. Empty grid space is hatched: a 1px line every 7px at -45 degrees on `--color-sunken`, a fill a little darker than the page (black in dark mode). The hatch is painted once on the board pane and scrolls with it, so the stripes line up across every group and fill the space below the last row. The line mixes 4% ink into that fill, so the hatch reads as a tone, not as stripes. Every card is filled, so the hatch shows only where there is no card. The hatch marks empty space and doesn't replace separators, because two cards with the same fill still need a line between them.
22. Links live in the panel: there, URLs, Markdown links and PR numbers of 4 or more digits (#1234, when `BORED_PR_URL` is set) open in a new tab. Cards and Done rows show the same text plain, so the whole card opens the panel, and the panel shows everything the card shows, in full.
23. Only content scrolls: the page never moves. The cards and Done list scroll in one pane under the fixed new-task header, and the thread scrolls between the panel's fixed title bar and message box. Each pane keeps the native bounce (`overscroll-behavior: contain`), so the bounce never moves a header or footer.
24. Done starts collapsed: its header is a toggle that shows the count ("Done this week · 24"), and the board remembers whether it is open. Today and This week show only when it is open.
25. Backlog cards have no tint and muted text, so they read as later than In progress.
