#!/usr/bin/env python3
"""Draws the diagrams in this folder as SVG files. Every position is placed by hand: edit a diagram's function and run
`python3 docs/assets/draw.py`, then look at the result in light and dark mode before keeping it."""

import html
import pathlib

HERE = pathlib.Path(__file__).parent

STYLE = """
    svg {
      --bg: #ffffff;
      --person: #08427b;
      --container: #1168bd;
      --component: #85bbf0;
      --external: #6b7280;
      --line: #4b5563;
      --label: #374151;
      --boundary: #6b7280;
      --band: #d1d5db;
      --band-label: #6b7280;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      svg {
        --bg: #0d1117;
        --external: #57606a;
        --line: #9ca3af;
        --label: #d1d5db;
        --boundary: #8b949e;
        --band: #30363d;
        --band-label: #8b949e;
      }
    }
    .canvas { fill: var(--bg); }
    .person { fill: var(--person); }
    .container { fill: var(--container); }
    .component { fill: var(--component); }
    .external { fill: var(--external); }
    .planned { fill: none; stroke: var(--container); stroke-width: 1.5; stroke-dasharray: 6 4; }
    .rim { fill: none; stroke: #ffffff; stroke-opacity: 0.55; stroke-width: 1.5; }
    .name { fill: #ffffff; font-size: 16px; font-weight: 700; text-anchor: middle; }
    .name.small { font-size: 14px; }
    .type { fill: #ffffff; fill-opacity: 0.85; font-size: 11px; text-anchor: middle; }
    .text { fill: #ffffff; font-size: 12.5px; text-anchor: middle; }
    .on-light { fill: #000000; fill-opacity: 1; }
    .boundary { fill: none; stroke: var(--boundary); stroke-width: 1.5; stroke-dasharray: 8 5; }
    .boundary-name { fill: var(--label); font-size: 14px; font-weight: 700; }
    .boundary-type { fill: var(--band-label); font-size: 11px; }
    .band { fill: none; stroke: var(--band); stroke-width: 1.25; }
    .band-label { fill: var(--band-label); font-size: 12px; font-weight: 600; letter-spacing: 0.04em; }
    .rel { fill: none; stroke: var(--line); stroke-width: 1.5; }
    .rel.async { stroke-dasharray: 6 4; }
    .arrowhead { fill: var(--line); }
    .label { fill: var(--label); font-size: 12px; paint-order: stroke; stroke: var(--bg); stroke-width: 5px; stroke-linejoin: round; }
    .label.tech { font-size: 11px; fill-opacity: 0.8; }
    .decision { fill: var(--bg); stroke: var(--line); stroke-width: 1.5; }
    .decision-text { fill: var(--label); font-size: 12.5px; text-anchor: middle; }
    .lifeline { fill: none; stroke: var(--band-label); stroke-width: 1.25; stroke-dasharray: 3 5; }
    .note { fill: var(--bg); stroke: var(--band-label); stroke-width: 1.25; }
    .note-text { fill: var(--label); font-size: 12px; text-anchor: middle; }
    .start { fill: var(--line); }
    .entity { fill: var(--bg); stroke: var(--container); stroke-width: 1.5; }
    .field { fill: var(--label); font-size: 12px; }
    .field.key { font-weight: 700; }
    .foot { fill: none; stroke: var(--line); stroke-width: 1.5; }
"""

LETTER = {16: 9.0, 14: 7.9, 12.5: 6.6, 12: 6.3, 11: 5.8}


def esc(value):
    return html.escape(value, quote=False)


def fits(value, size, width, what):
    """Warns when a line of text is likely to run past the room it has, so an overflow is caught before it is drawn."""
    needed = len(value) * LETTER[size]
    if needed > width:
        print(f"  too wide ({needed:.0f} of {width:.0f}): {what}: {value}")


def tag(cls, x, y, value, anchor=None):
    place = f' text-anchor="{anchor}"' if anchor else ""
    return f'<text class="{cls}" x="{x}" y="{y}"{place}>{esc(value)}</text>'


def lines_in(kind, x, y, w, name, kind_of, lines, small=False):
    """The three kinds of line every element carries: its name, its type in brackets, and what it does."""
    tone = " on-light" if kind in ("component",) else ""
    middle = x + w / 2
    size = 14 if small else 16
    fits(name, size, w - 12, "name")
    out = [tag(f"name{' small' if small else ''}{tone}", middle, y + 30, name)]
    below = y + 30
    if kind_of:
        fits(kind_of, 11, w - 8, "type")
        below += 18
        out.append(tag(f"type{tone}", middle, below, kind_of))
    for line in lines:
        fits(line, 12.5, w - 10, "text")
        below += 22 if line is lines[0] else 17
        out.append(tag(f"text{tone}", middle, below, line))
    return out


def box(kind, x, y, w, h, name, kind_of, lines, small=False):
    return "\n".join([f'<rect class="{kind}" x="{x}" y="{y}" width="{w}" height="{h}" rx="10"/>', *lines_in(kind, x, y, w, name, kind_of, lines, small)])


def person(x, y, w, h, name, kind_of, lines, kind="person"):
    middle = x + w / 2
    return "\n".join(
        [
            f'<circle class="{kind}" cx="{middle}" cy="{y + 22}" r="22"/>',
            f'<rect class="{kind}" x="{x}" y="{y + 42}" width="{w}" height="{h}" rx="20"/>',
            *lines_in(kind, x, y + 42 + 4, w, name, kind_of, lines),
        ]
    )


def cylinder(x, y, w, h, name, kind_of, lines):
    half = w / 2
    return "\n".join(
        [
            f'<path class="container" d="M{x},{y + 12} a{half},12 0 0 1 {w},0 v{h - 24} a{half},12 0 0 1 -{w},0 z"/>',
            f'<path class="rim" d="M{x},{y + 12} a{half},12 0 0 0 {w},0"/>',
            *lines_in("container", x, y + 14, w, name, kind_of, lines),
        ]
    )


def rel(path, later=False, both=False):
    start = ' marker-start="url(#arrow)"' if both else ""
    return f'<path class="rel{" async" if later else ""}" d="{path}" marker-end="url(#arrow)"{start}/>'


def label(x, y, value, anchor="start", tech=False):
    return tag(f"label{' tech' if tech else ''}", x, y, value, None if anchor == "start" else anchor)


def boundary(x, y, w, h, name, kind_of):
    return "\n".join(
        [
            f'<rect class="boundary" x="{x}" y="{y}" width="{w}" height="{h}" rx="12"/>',
            f'<text class="boundary-name" x="{x + 16}" y="{y + h - 30}">{esc(name)}</text>',
            f'<text class="boundary-type" x="{x + 16}" y="{y + h - 13}">{esc(kind_of)}</text>',
        ]
    )


def band(x, y, w, h, name):
    return f'<rect class="band" x="{x}" y="{y}" width="{w}" height="{h}" rx="8"/>\n<text class="band-label" x="{x + 14}" y="{y + 20}">{esc(name)}</text>'


def diamond(cx, cy, w, h, lines):
    points = f"{cx},{cy - h / 2} {cx + w / 2},{cy} {cx},{cy + h / 2} {cx - w / 2},{cy}"
    out = [f'<polygon class="decision" points="{points}"/>']
    first = cy + 4 - (len(lines) - 1) * 8.5
    for order, line in enumerate(lines):
        fits(line, 12.5, w * 0.62, "decision")
        out.append(tag("decision-text", cx, first + order * 17, line))
    return "\n".join(out)


def plain(kind, x, y, w, h, lines, rx=10, bold_first=False):
    """A box that holds only words, as a flowchart's steps and outcomes and a state do."""
    tone = " on-light" if kind == "component" else ""
    out = [f'<rect class="{kind}" x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}"/>']
    first = y + h / 2 + 4.5 - (len(lines) - 1) * 8.5
    for order, line in enumerate(lines):
        cls = "name small" if bold_first and order == 0 else "text"
        fits(line, 14 if bold_first and order == 0 else 12.5, w - 10, "plain")
        out.append(tag(f"{cls}{tone}", x + w / 2, first + order * 17, line))
    return "\n".join(out)


def participant(kind, x, w, name, kind_of, bottom):
    """One party to a sequence: its box at the top and its lifeline down the page."""
    middle = x + w / 2
    tone = " on-light" if kind == "component" else ""
    fits(name, 14, w - 10, "participant")
    fits(kind_of, 11, w - 6, "participant type")
    return "\n".join(
        [
            f'<path class="lifeline" d="M{middle},74 V{bottom}"/>',
            f'<rect class="{kind}" x="{x}" y="20" width="{w}" height="54" rx="10"/>',
            tag(f"name small{tone}", middle, 43, name),
            tag(f"type{tone}", middle, 60, kind_of),
        ]
    )


def message(y, x_from, x_to, value, later=False, tech=None, at=None):
    """A call or an answer between two lifelines, with its words above the line. `at` moves the words off a lifeline the line passes over."""
    middle = at if at is not None else (x_from + x_to) / 2
    fits(value, 12, (2 * min(abs(middle - x_from), abs(middle - x_to)) if at is not None else abs(x_to - x_from)) - 16, "message")
    out = [rel(f"M{x_from},{y} H{x_to - 2 if x_to > x_from else x_to + 2}", later), label(middle, y - 8, value, "middle")]
    if tech:
        out.append(label(middle, y + 15, tech, "middle", True))
    return "\n".join(out)


def note(x, y, w, h, lines):
    out = [f'<rect class="note" x="{x}" y="{y}" width="{w}" height="{h}" rx="6"/>']
    first = y + h / 2 + 4 - (len(lines) - 1) * 8
    for order, line in enumerate(lines):
        fits(line, 12, w - 10, "note")
        out.append(tag("note-text", x + w / 2, first + order * 16, line))
    return "\n".join(out)


def entity(x, y, w, name, fields):
    """A record and its fields. A field in bold is one a relation hangs on."""
    height = 34 + len(fields) * 19 + 8
    out = [
        f'<rect class="entity" x="{x}" y="{y}" width="{w}" height="{height}" rx="8"/>',
        f'<path class="container" d="M{x},{y + 34} v-26 a8,8 0 0 1 8,-8 h{w - 16} a8,8 0 0 1 8,8 v26 z"/>',
        tag("name small", x + w / 2, y + 23, name),
    ]
    for order, field in enumerate(fields):
        key = field.startswith("*")
        value = field.lstrip("*")
        fits(value, 12, w - 20, "field")
        out.append(tag(f"field{' key' if key else ''}", x + 12, y + 34 + 19 * (order + 1), value))
    return "\n".join(out), height


def many(x, y, way):
    """The forked end of a relation, on the side that has many: `way` is the direction the line arrives from."""
    dx, dy = {"left": (-12, 0), "right": (12, 0), "up": (0, -12), "down": (0, 12)}[way]
    if dx:
        return f'<path class="foot" d="M{x + dx},{y} L{x},{y - 7} M{x + dx},{y} L{x},{y + 7}"/>'
    return f'<path class="foot" d="M{x},{y + dy} L{x - 7},{y} M{x},{y + dy} L{x + 7},{y}"/>'


def one(x, y, way):
    """The barred end of a relation, on the side that has one."""
    dx, dy = {"left": (-8, 0), "right": (8, 0), "up": (0, -8), "down": (0, 8)}[way]
    if dx:
        return f'<path class="foot" d="M{x + dx},{y - 7} V{y + 7}"/>'
    return f'<path class="foot" d="M{x - 7},{y + dy} H{x + 7}"/>'


def write(name, width, height, title, desc, parts):
    body = "\n".join(parts)
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}" role="img" aria-labelledby="title desc">
  <title id="title">{esc(title)}</title>
  <desc id="desc">{esc(desc)}</desc>
  <style>{STYLE}  </style>
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
      <path class="arrowhead" d="M0,0 L10,5 L0,10 z"/>
    </marker>
  </defs>
  <rect class="canvas" width="{width}" height="{height}"/>
{body}
</svg>
"""
    (HERE / name).write_text(svg)
    print(f"wrote {name}")


def container_diagram():
    write(
        "container-diagram.svg",
        1000,
        826,
        "The parts of pagemark and who uses them",
        "A reader uses the viewer and behaviours in a browser. The viewer asks either a browser engine, in the same "
        "browser, or the server for page images, tiles and words. A backend or agent calls the server over HTTP. The "
        "server reads and draws pages with an engine thread, reads untrusted pages with OCR, and keeps readings, page "
        "images and files in a store.",
        [
            person(400, 8, 240, 92, "Reader", "[Person]", ["Reads a document beside the data", "that was taken from it"]),
            boundary(20, 188, 660, 626, "pagemark", "[Software System]"),
            band(36, 204, 628, 184, "IN THE READER'S BROWSER"),
            box("container", 400, 240, 240, 124, "Viewer and behaviours", "[Container: TypeScript in the page]", ["Shows page images, marks and", "attachments. Finds and compares."]),
            box("container", 50, 240, 200, 124, "Browser engine", "[Container: PDFium in a worker]", ["Draws pages and reads text", "layers with no server"]),
            band(36, 420, 628, 332, "ON A SERVER"),
            box("container", 400, 456, 240, 124, "Server", "[Container: Hono on Node.js]", ["Reads uploads, says where quotes", "are, draws page images"]),
            box("container", 50, 456, 200, 124, "Engine thread", "[Container: PDFium, own thread]", ["Reads and draws pages.", "Ended if a page stalls."]),
            box("container", 50, 612, 200, 118, "OCR", "[Container: Tesseract]", ["Reads the words on pages", "whose text is not trusted"]),
            cylinder(450, 626, 190, 112, "Store", "[Data store: folder]", ["Readings, images, files"]),
            box("external", 790, 456, 200, 124, "Backend or agent", "[External system]", ["Asks where text is and", "looks at page images"]),
            rel("M520,142 V238"),
            label(532, 176, "Reads, searches, zooms"),
            rel("M400,302 H252"),
            label(325, 276, "Asks for images,", "middle"),
            label(325, 291, "tiles and words", "middle"),
            label(325, 320, "[Worker messages]", "middle", True),
            rel("M520,364 V454"),
            label(508, 408, "Fetches readings, page images and tiles [HTTP]", "end"),
            rel("M400,518 H252"),
            label(325, 506, "Reads and draws", "middle"),
            label(325, 536, "[Thread messages]", "middle", True),
            rel("M420,580 V671 H252"),
            label(336, 661, "Sends page images", "middle"),
            rel("M545,580 V628"),
            label(557, 610, "Reads, writes"),
            rel("M790,518 H642"),
            label(688, 506, "Uploads, asks"),
            label(688, 536, "[HTTP]", "start", True),
        ],
    )


def packages_diagram():
    component = lambda x, y, w, name, kind_of, lines: box("component", x, y, w, 104, name, kind_of, lines, True)
    write(
        "packages.svg",
        980,
        810,
        "The packages and what each is built on",
        "On the screen side, pagemark-react wraps pagemark-behaviours, which makes marks for pagemark-viewer, which "
        "places boxes from pagemark-core. The behaviours read documents from pagemark-document, the source of an "
        "open document's words and pictures, and pagemark-browser is one of its sources. On the reading side, "
        "pagemark-browser and pagemark-server run pagemark-engine, and the server also uses pagemark-ocr-tesseract. "
        "The engine and the OCR each implement a shape that pagemark-reader owns. The reader builds readings in the "
        "format pagemark-core defines, which pagemark-document uses too.",
        [
            band(20, 16, 370, 484, "ON SCREEN"),
            band(410, 16, 550, 484, "READING AND DRAWING"),
            component(60, 48, 290, "pagemark-react", "[Component: bindings]", ["A component, an attachment", "and a hook for each behaviour"]),
            component(60, 204, 290, "pagemark-behaviours", "[Component: no framework]", ["Search, hover, select and", "compare, over a document"]),
            component(60, 360, 290, "pagemark-viewer", "[Component: no framework]", ["Page images, tiles, marks,", "attachments, zoom and pointer"]),
            component(430, 48, 245, "pagemark-browser", "[Component: delivery]", ["Opens a PDF in the reader's", "own browser"]),
            component(695, 48, 245, "pagemark-server", "[Component: delivery]", ["The HTTP API and the", "documents it keeps"]),
            component(430, 204, 245, "pagemark-engine", "[Component: PDFium]", ["Reads characters, draws pages", "and parts of pages"]),
            component(695, 204, 245, "pagemark-ocr-tesseract", "[Component: Tesseract]", ["Reads the words on a", "page image"]),
            component(562, 360, 246, "pagemark-reader", "[Component: reading]", ["Text layer to words, trust check,", "hidden words, OCR when needed"]),
            component(250, 540, 270, "pagemark-document", "[Component: no framework]", ["An open document, and its source:", "a server, a browser, or both"]),
            box("component", 250, 690, 480, 104, "pagemark-core", "[Component: no dependencies]", ["The reading format. Find a quote, locate, compare, paragraphs."], True),
            rel("M205,152 V202"),
            label(217, 182, "Binds each one"),
            rel("M205,308 V358"),
            label(217, 338, "Makes marks for"),
            rel("M130,464 V742 H248"),
            label(142, 600, "Places boxes from"),
            rel("M350,256 H369 V538"),
            label(360, 486, "Reads documents from", "end"),
            rel("M430,100 H399 V538"),
            label(411, 526, "Is one of its sources"),
            rel("M385,644 V688"),
            label(397, 672, "Uses its format"),
            rel("M552,152 V202"),
            label(540, 182, "Runs in a worker", "end"),
            rel("M760,152 L650,202"),
            label(684, 172, "Runs in a thread", "end"),
            rel("M830,152 V202"),
            label(842, 182, "Reads with"),
            rel("M552,308 L640,358"),
            label(578, 340, "Implements PdfEngine", "end"),
            rel("M830,308 L742,358"),
            label(804, 340, "Implements OcrEngine"),
            rel("M700,464 V688"),
            label(712, 600, "Builds readings in its format"),
        ],
    )


def viewer_parts_diagram():
    part = lambda x, name, lines: box("component", x, 410, 140, 96, name, "[Part]", lines, True)
    write(
        "viewer-parts.svg",
        940,
        590,
        "A view and the parts made over it",
        "A view says where the pages are and tells of every change. pagemark's own frame is one view: it lays out the "
        "pages, zooms and scrolls them. A frame an application built itself becomes a view when viewOver measures its "
        "elements. Six parts are made over a view and know nothing else: Pictures, Text, Links, Marks, Attachments "
        "and Pointer. Each asks the view where the pages are and hears of every change. Pictures also asks the "
        "document source for page images and tiles, and Pointer asks Marks which marks are under a point.",
        [
            box("external", 20, 16, 210, 96, "Document source", "[External system]", ["A server, or this browser"]),
            box("component", 270, 16, 300, 104, "pagemark's own frame", "[Component: createViewer]", ["Lays out the pages,", "zooms and scrolls them"], True),
            box("external", 610, 16, 310, 104, "A frame of your own", "[External system]", ["Your pane, your page elements,", "your zoom and your bar"], True),
            box("component", 330, 210, 420, 100, "View", "[Interface]", ["The page elements, where each is on", "screen, and word of every change"], True),
            rel("M420,122 V208"),
            label(408, 170, "Is a view", "end"),
            rel("M765,122 V160 H660 V208"),
            label(777, 150, "viewOver measures it"),
            boundary(10, 370, 920, 208, "Parts", "[Made over a view, each knowing the view alone]"),
            part(24, "Pictures", ["Page images", "and tiles"]),
            part(174, "Text", ["Words a reader", "selects and copies"]),
            part(324, "Links", ["The file's", "own links"]),
            part(474, "Marks", ["Marks, by", "named layer"]),
            part(624, "Attachments", ["Your elements,", "held at a place"]),
            part(774, "Pointer", ["Hover, press", "and drag"]),
            rel("M540,368 V312"),
            label(552, 346, "Ask where the pages are, hear of every change"),
            rel("M94,408 V114"),
            label(106, 250, "Asks for page"),
            label(106, 265, "images and tiles"),
            rel("M844,508 V540 H544 V508"),
            label(694, 560, "Asks which marks are under a point", "middle"),
        ],
    )


def reading_flow_diagram():
    write(
        "reading-flow.svg",
        900,
        716,
        "Where a page's words come from",
        "A picture file is read by OCR. A PDF page with no text layer, or with a text layer that fails the trust "
        "check, is read by OCR. A scan layer is read by OCR only when scan layers are set to be read again. Every "
        "other page takes its words from its text layer, and each word is checked against the drawn page.",
        [
            plain("component", 190, 16, 220, 44, ["A page of the file"]),
            diamond(300, 126, 300, 84, ["Is the file a picture?"]),
            diamond(300, 246, 300, 84, ["Does the page have", "a text layer?"]),
            diamond(300, 366, 300, 84, ["Does the trust check pass?"]),
            diamond(300, 486, 300, 84, ["Is it a scan layer, with", "scan layers set to reread?"]),
            plain("container", 620, 228, 250, 100, ["source: \"ocr\"", "The page is drawn and", "OCR reads its words"], bold_first=True),
            plain("container", 150, 590, 300, 104, ["source: \"layer\"", "Words come from the text layer.", "Each is checked against the page."], bold_first=True),
            rel("M300,60 V82"),
            rel("M450,126 H745 V226"),
            label(462, 116, "Yes, reason “picture”"),
            rel("M300,168 V202"),
            label(312, 190, "No"),
            rel("M450,246 H618"),
            label(462, 236, "No, “no text layer”"),
            rel("M300,288 V322"),
            label(312, 310, "Yes"),
            rel("M450,366 H700 V330"),
            label(462, 356, "No, “garbled text layer”"),
            rel("M300,408 V442"),
            label(312, 430, "Yes"),
            rel("M450,486 H800 V330"),
            label(462, 476, "Yes, “earlier OCR's text layer set aside”"),
            rel("M300,528 V588"),
            label(312, 562, "No"),
        ],
    )


def document_status_diagram():
    state = lambda x, y, name: plain("container", x, y, 150, 50, [name], bold_first=True)
    write(
        "document-status.svg",
        800,
        300,
        "The states of a document",
        "An uploaded file starts as reading. It becomes ready when every page has been read, or failed when it could "
        "not be read. A ready document uploaded again with a request to read it again, or a failed document uploaded "
        "again, goes back to reading.",
        [
            '<circle class="start" cx="50" cy="150" r="8"/>',
            state(160, 125, "reading"),
            state(580, 60, "ready"),
            state(580, 190, "failed"),
            rel("M58,150 H158"),
            label(108, 140, "File uploaded", "middle"),
            rel("M310,138 H440 V85 H578"),
            label(509, 75, "Every page read", "middle"),
            rel("M310,162 H440 V215 H578"),
            label(509, 205, "Could not be read", "middle"),
            rel("M655,60 V28 H235 V123"),
            label(445, 46, "Uploaded again, to be read again", "middle"),
            rel("M655,240 V272 H235 V177"),
            label(445, 262, "Uploaded again", "middle"),
        ],
    )


def open_document_sequence():
    app, viewer, server, engine = 105, 355, 605, 855
    between = (app + viewer) / 2
    bottom = 652
    write(
        "open-document-sequence.svg",
        960,
        672,
        "Opening a document",
        "The application uploads a file and the server answers at once with an id while it goes on reading the pages "
        "with the engine and OCR. The application asks for the outline until the document is ready, then for the "
        "words of the first pages, and builds the viewer. The viewer fetches a small page image and then a sharp "
        "one. As the reader moves on, it tells the application which page is in view, and the application fetches "
        "the words of the pages around it.",
        [
            participant("external", 20, 170, "Your application", "[External system]", bottom),
            participant("container", 270, 170, "Viewer", "[Container]", bottom),
            participant("container", 520, 170, "Server", "[Container]", bottom),
            participant("container", 770, 170, "Engine and OCR", "[Container]", bottom),
            message(112, app, server, "POST /api/documents, with the file", at=between),
            message(150, server, app, "201: its id, status “reading”", True, at=between),
            message(192, server, engine, "Reads each page", True),
            note(700, 204, 240, 30, ["Reading goes on after the answer"]),
            message(272, app, server, "GET /api/documents/:id", at=between),
            message(310, server, app, "The outline: status and page sizes", True, at=between),
            note(118, 322, 216, 30, ["Repeated until status is “ready”"]),
            message(388, app, server, "GET …/pages?from=0&count=10", at=between),
            message(426, server, app, "The words of the first ten pages", True, at=between),
            message(468, app, viewer, "createViewer(pages, imageUrl, …)"),
            message(510, viewer, server, "GET …/pages/0/image?scale=0.5"),
            message(548, server, viewer, "A small page image, then a sharp one", True),
            message(590, viewer, app, "onPageInView: the reader is at page 60"),
            message(632, app, server, "GET …/pages?from=50, then 60", at=between),
        ],
    )


def zoom_sequence():
    reader, viewer, source, drawer = 95, 335, 585, 845
    bottom = 536
    write(
        "zoom-sequence.svg",
        960,
        556,
        "Zooming far in",
        "When a reader zooms far in, the viewer asks the document source for the whole page only up to a modest size, "
        "then asks for one tile for each part of the page under the pane. The source has the server or the "
        "browser engine draw each box. When the reader scrolls, the viewer gives back the tiles left behind and asks "
        "for the tiles now under the pane.",
        [
            participant("person", 20, 150, "Reader", "[Person]", bottom),
            participant("container", 250, 170, "Viewer", "[Container]", bottom),
            participant("container", 500, 170, "Document source", "[Container: document]", bottom),
            participant("container", 750, 190, "Server or engine", "[Container]", bottom),
            message(112, reader, viewer, "Zooms far in"),
            message(154, viewer, source, "imageUrl(page, 3)"),
            note(347, 166, 226, 30, ["A whole page: 6 megapixels at most"]),
            message(232, viewer, source, "tileUrl(page, 16, box)"),
            message(272, source, drawer, "Draws that box at 16 pixels per unit"),
            message(312, drawer, source, "A tile of 512 pixels", True),
            message(350, source, viewer, "Its address", True),
            note(347, 362, 396, 30, ["Once for each tile under the pane, nearest the middle first"]),
            message(432, reader, viewer, "Scrolls"),
            message(474, viewer, source, "releaseImage(tiles left behind)"),
            message(514, viewer, source, "tileUrl(page, 16, the next boxes)"),
        ],
    )


def remote_call_sequence():
    caller, held, served, engine = 90, 285, 712, 875
    between = 510
    bottom = 470
    write(
        "remote-call-sequence.svg",
        960,
        540,
        "One call across two threads",
        "Code in the caller's thread calls readPage on the remote. The remote keeps a promise under a new id and "
        "posts a message with that id, the method's name and its values to the engine's thread. There, serve runs the "
        "method of that name on the engine and posts back a message with the same id and what the engine gave. The "
        "remote finds the promise it kept under that id and resolves it, and the caller has its answer.",
        [
            boundary(10, 8, 390, 524, "The caller's thread", "[Thread: the page, or the server]"),
            boundary(620, 8, 330, 524, "The engine's thread", "[Thread: a worker]"),
            participant("container", 20, 140, "Your code", "[Caller]", bottom),
            participant("component", 190, 190, "Remote", "[remote(port).call]", bottom),
            participant("component", 632, 160, "serve", "[serve(port, engine)]", bottom),
            participant("container", 810, 130, "Engine", "[The served object]", bottom),
            message(112, caller, held, "readPage(3)"),
            note(190, 124, 190, 30, ["Keeps a promise under id 7"]),
            message(196, held, served, "A message: id 7, readPage, [3]", False, "postMessage", between),
            message(250, served, engine, "readPage(3)"),
            message(292, engine, served, "The characters", True),
            message(334, served, held, "A message: id 7, the characters", True, "postMessage", between),
            note(190, 362, 190, 30, ["Finds the promise under id 7"]),
            message(438, held, caller, "The promise resolves", True),
        ],
    )


def paragraph_rule_diagram():
    asks = [
        (126, ["Is it higher on the page than", "the middle of the line before?"], "Yes: a new column"),
        (246, ["Is it in much larger", "or much smaller print?"], "Yes"),
        (366, ["Does it begin with a list marker", "or a label ending in a colon?"], "Yes"),
        (486, ["Is it further below than lines", "of that print usually are?"], "Yes"),
        (606, ["Did the line before have plenty", "of room left for its first word?"], "Yes"),
        (726, ["Does it leave the left edge", "the paragraph keeps?"], "Yes"),
    ]
    parts = [
        plain("component", 170, 16, 260, 44, ["A line, and the line before it"]),
        plain("container", 660, 84, 200, 684, ["Starts a paragraph"], bold_first=True),
        plain("container", 170, 818, 260, 56, ["Continues the paragraph"], bold_first=True),
        rel("M300,60 V82"),
    ]
    for middle, lines, yes in asks:
        parts += [diamond(300, middle, 400, 84, lines), rel(f"M500,{middle} H658"), label(512, middle - 10, yes)]
        if middle != asks[-1][0]:
            parts += [rel(f"M300,{middle + 42} V{middle + 76}"), label(312, middle + 64, "No")]
    parts += [rel("M300,768 V816"), label(312, 798, "No")]
    write(
        "paragraph-rule.svg",
        900,
        892,
        "Does a line start a paragraph?",
        "A line starts a paragraph when it is higher on the page than the middle of the line before, is in much "
        "larger or smaller print, begins with a list marker or a label ending in a colon, sits further below than "
        "lines of that print usually do, follows a line that had plenty of room left for its first word, or leaves "
        "the left edge the paragraph keeps. Otherwise it continues the paragraph.",
        parts,
    )


def reading_model_diagram():
    reading, _ = entity(30, 30, 200, "Reading", ["*id", "name", "kind: pdf | image", "status", "error?", "pageCount", "pagesRead", "*pages"])
    page, page_height = entity(330, 30, 220, "PageReading", ["*index", "width, height", "source: layer | ocr", "sourceReason?", "hiddenWords?", "unread?", "text", "*words", "*lines"])
    word, word_height = entity(660, 30, 290, "Word", ["text", "box", "edges?", "*line", "start, end", "confidence?", "hidden?: unseen | tiny"])
    line, _ = entity(660, 268, 290, "Line", ["box", "*firstWord", "*lastWord"])
    match, _ = entity(30, 350, 250, "Match", ["*page", "*firstWord, lastWord", "rects", "continued?"])
    paragraph, _ = entity(330, 350, 290, "Paragraph", ["*page", "*firstLine, lastLine", "firstWord, lastWord", "box, rects", "text", "marker?, heading?"])
    page_bottom = 30 + page_height
    word_bottom = 30 + word_height
    write(
        "reading-model.svg",
        980,
        540,
        "The reading and what is worked out from it",
        "A reading has many page readings. A page reading has many words and many lines. A line points at its first "
        "and last word. A match and a paragraph are worked out from a reading: each names a page by its index, a "
        "match names a range of words, and a paragraph names a range of lines.",
        [
            reading,
            page,
            word,
            line,
            match,
            paragraph,
            '<path class="rel" d="M230,110 H330"/>',
            one(230, 110, "right"),
            many(330, 110, "left"),
            label(280, 100, "pages", "middle"),
            '<path class="rel" d="M550,110 H660"/>',
            one(550, 110, "right"),
            many(660, 110, "left"),
            label(605, 100, "words", "middle"),
            '<path class="rel" d="M550,210 H605 V310 H660"/>',
            one(550, 210, "right"),
            many(660, 310, "left"),
            label(617, 262, "lines"),
            rel(f"M805,268 V{word_bottom + 2}", True),
            label(817, 250, "first and last word"),
            rel(f"M155,350 V304 H400 V{page_bottom + 2}", True),
            label(277, 294, "on a page, by its index", "middle"),
            rel(f"M475,350 V{page_bottom + 2}", True),
            label(487, 320, "on a page"),
        ],
    )


if __name__ == "__main__":
    container_diagram()
    packages_diagram()
    viewer_parts_diagram()
    reading_flow_diagram()
    document_status_diagram()
    open_document_sequence()
    zoom_sequence()
    remote_call_sequence()
    paragraph_rule_diagram()
    reading_model_diagram()
