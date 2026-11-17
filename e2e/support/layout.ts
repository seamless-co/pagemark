/** NOTE: what the viewer lays out and how the checks name it, kept in one place so no check spells it its own way. */

/** NOTE: the room the viewer leaves around a page that fits the pane, half on each side. */
export const ROOM = 48;

/** NOTE: the space between two pages of a row. */
export const GAP = 16;

export const pageAt = (index: number) => `.pm-page[data-page="${index}"]`;

/** NOTE: the element holding one word of a page's selectable text, named by its line and its place on that line. */
export const wordAt = (page: number, line: number, word: number) => `${pageAt(page)} .pm-word[data-line="${line}"][data-word="${word}"]`;

/** NOTE: a page of the demo's own frame, which is not pagemark's and sets no attribute pagemark knows. */
export const framePageAt = (index: number) => `.frame-page:nth-child(${index + 1})`;
