import pathlib
W, H = 1280, 1032
out = []
def add(s): out.append(s)
FONT = 'font-family="-apple-system, system-ui, Segoe UI, Helvetica, Arial, sans-serif"'
def text(x, y, s, size=13, weight=400, fill="#1c1d22", anchor="start", extra=""):
    add(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}" {extra}>{s}</text>')
def box(x, y, w, h, fill, stroke, dash=False, r=8, sw=1.2):
    d = ' stroke-dasharray="6 4"' if dash else ""
    add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{d}/>')
def chip(x, y, w, h, title, lines=(), proposed=False):
    box(x, y, w, h, "#ffffff", "#8a8fa0" if proposed else "#aeb3c2", dash=proposed, r=6)
    cy = y + (h - (16 + 15 * len(lines))) / 2 + 13
    text(x + w / 2, cy, title, 13, 600, "#5b6070" if proposed else "#1c1d22", "middle")
    for i, line in enumerate(lines):
        text(x + w / 2, cy + 16 + 15 * i, line, 11.5, 400, "#6a6d78", "middle")
def layer(x, y, w, h, title, note=None, tone="plain"):
    fill, stroke = {"plain": ("#f6f7f9", "#d3d6df"), "core": ("#eaf1ff", "#7f9fe0"), "apps": ("#f1f1f4", "#cfd2da")}[tone]
    box(x, y, w, h, fill, stroke, r=10, sw=1.4)
    text(x + 16, y + 22, title, 12, 700, "#3d4150", extra='letter-spacing="0.5"')
    if note:
        text(x + w - 16, y + 22, note, 11.5, 600, "#6a6d78", "end")
def parts(item):
    return (item + ((), False))[:3] if isinstance(item, tuple) else (item, (), False)
def row(x, y, w, h, items, gap=8):
    cw = (w - gap * (len(items) - 1)) / len(items)
    for i, item in enumerate(items):
        chip(x + i * (cw + gap), y, cw, h, *parts(item))
def arrow(x1, y1, x2, y2):
    add(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#6a6d78" stroke-width="1.6" marker-end="url(#tip)"/>')

add(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" {FONT}>')
add('<defs><marker id="tip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#6a6d78"/></marker></defs>')
add(f'<rect width="{W}" height="{H}" fill="#ffffff"/>')
text(40, 46, "pagemark: where each line is drawn", 22, 700)
lx = 1046
box(lx, 28, 26, 18, "#ffffff", "#aeb3c2", r=4); text(lx + 34, 42, "built", 12.5)
box(lx + 86, 28, 26, 18, "#ffffff", "#8a8fa0", dash=True, r=4); text(lx + 120, 42, "proposed", 12.5)

layer(40, 70, 1200, 86, "APPLICATIONS", tone="apps")
row(56, 100, 1168, 44, [("Demo app", ("browser and server",)), ("A product", ("its own web app and API",)), ("An agent or script", ("HTTP only",))], gap=12)

LX, LW, RX, RW = 40, 590, 690, 550
text(LX, 186, "SHOWING: IN THE BROWSER", 12, 700, "#6a6d78", extra='letter-spacing="1"')
text(RX, 186, "READING AND DRAWING", 12, 700, "#6a6d78", extra='letter-spacing="1"')

layer(LX, 198, LW, 100, "BINDINGS", "pagemark-react · thin wrappers, no logic of their own")
row(LX + 16, 232, LW - 32, 54, [("React", ("viewer, attachment and", "one hook per behaviour")), ("Vue, Angular, plain pages", ("wrap the same behaviours",), True)])
layer(LX, 322, LW, 150, "BEHAVIOURS", "pagemark-behaviours · no framework, tested without a browser")
row(LX + 16, 356, LW - 32, 46, ["Search", "Hover a line", "Select", "Read a box", "Hidden words"])
row(LX + 16, 410, LW - 32, 46, ["Quote list", "Compare marks", "Words on demand", "Picture source"])
layer(LX, 496, LW, 130, "VIEWER", "pagemark-viewer · four parts and one composer")
row(LX + 16, 530, LW - 32, 82, [("Viewport", ("zoom, scroll, fit,", "page to screen")), ("Pictures", ("small, then sharp;", "far pages unload")), ("Layers", ("marks and", "attachments")), ("Pointer", ("hover, press,", "drag"))])

layer(RX, 198, RW, 100, "DELIVERY", "pagemark-server · pagemark-browser")
row(RX + 16, 232, RW - 32, 54, [("HTTP API", ("documents, words, pictures,", "find, compare")), ("Documents", ("read on upload; keep the", "reading and drawn pictures")), ("Browser worker", ("draws pages on the", "reader's own machine"))])
layer(RX, 322, RW, 150, "READER", "pagemark-reader · turns a file into a reading")
steps = [("convert", ("if needed",)), ("open", ("the file",)), ("text", ("layer",)), ("trust", ("check",)), ("hidden", ("words",)), ("OCR", ("if needed",)), ("reading", ("returned",))]
gap = 12; cw = (RW - 32 - gap * (len(steps) - 1)) / len(steps)
for i, s in enumerate(steps):
    x = RX + 16 + i * (cw + gap)
    chip(x, 356, cw, 46, *parts(s))
    if i < len(steps) - 1: arrow(x + cw + 2, 379, x + cw + gap - 2, 379)
row(RX + 16, 410, RW - 32, 46, [("readDocument(bytes, { openPdf, ocr, converter })", ("one call; knows no network, no storage and no engine by name",))])
layer(RX, 496, RW, 130, "SEAMS", "handed in by the application, never imported by the reader")
row(RX + 16, 530, RW - 32, 82, [("PDF engine", ("● PDFium", "pagemark-engine")), ("OCR", ("● Tesseract", "○ a cloud OCR")), ("Converter", ("○ LibreOffice", "○ a caller's own")), ("Storage", ("● local folder", "○ a bucket"))])

layer(40, 660, 1200, 108, "CORE", "pagemark-core · no dependencies; the same code runs in the browser, on the server and in the worker", "core")
row(56, 694, 1168, 60, [("Reading format", ("pages, words, boxes,", "where each page's words came from")), ("Find a quote", ("folded match,", "every place it occurs")), ("Locate", ("the line under a point,", "the words inside a box")), ("Compare", ("what changed between", "two readings"))], gap=12)

for x in (LX + LW / 2, RX + RW / 2):
    arrow(x, 156, x, 196); arrow(x, 298, x, 320); arrow(x, 472, x, 494); arrow(x, 626, x, 658)
add(f'<path d="M {LX + LW} 433 L 660 433 L 660 259 L {RX - 2} 259" fill="none" stroke="#6a6d78" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#tip)"/>')
text(652, 350, "asks for pictures and words", 11.5, 400, "#6a6d78", "middle", 'transform="rotate(-90 652 350)"')

text(40, 806, "The rules", 15, 700)
rules = [
    "1. Arrows point down only. A part may use what is below it, never what is above it or beside it. A test holds the code to this.",
    "2. Core owns the format and the logic. Nothing in core knows about PDFs, OCR, the network or the screen.",
    "3. Anything heavy, replaceable or opinionated sits behind a seam as its own package: PDF engine, OCR, converter, storage.",
    "    The reader owns each seam's shape; an implementation imports that shape and nothing else of the reader.",
    "4. The viewer draws only pictures, marks and attachments. Features such as compare or notes are behaviours built on top of it.",
    "5. A behaviour is written once without a framework; a React hook, or any other binding, only wraps it.",
]
for i, r in enumerate(rules):
    text(58 if r.startswith(" ") else 40, 832 + i * 22, r.strip(), 13.5)
text(40, 832 + len(rules) * 22 + 20, "● built   ○ proposed", 12, 400, "#6a6d78")
add("</svg>")
pathlib.Path(__file__).with_name("architecture.svg").write_text("\n".join(out))
