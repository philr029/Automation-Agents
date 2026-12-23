"""PDF, DOCX, CSV and JSON renderers."""
import csv
import io
import json
from dataclasses import asdict
from typing import Any
from xml.sax.saxutils import escape

from .data import label, words
from .markup import blocks
from .model import Bars, Facts, Item, Report, Table, Text

INK, MUTE, LINE, CYAN = "#0B0F17", "#5D687C", "#DCE2EA", "#00738C"
SEVERITY = {"critical": "#C1253A", "high": "#D9480F", "medium": "#8A5700", "low": "#00738C", "info": "#5D687C"}
DEMO = "Contains demonstration data. It does not describe real systems, people or events."


def clean(v: Any) -> str:
    return "".join(ch for ch in label(v) if ch in "\n\t" or ord(ch) >= 32)


def pdf(r: Report) -> bytes:
    from reportlab.lib.colors import HexColor
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import BaseDocTemplate, CondPageBreak, Flowable, Frame, KeepTogether, NextPageTemplate, PageBreak, PageTemplate, Paragraph, Spacer, TableStyle
    from reportlab.platypus import Table as T
    from reportlab.platypus.tableofcontents import TableOfContents
    base = ParagraphStyle("b", fontName="Helvetica", fontSize=9.5, leading=14, textColor=HexColor(INK), spaceAfter=6)
    S = lambda n, **k: ParagraphStyle(n, parent=base, **k)  # noqa: E731
    h1, h2, h3 = S("h1", fontName="Helvetica-Bold", fontSize=17, leading=22, spaceAfter=10), S("h2", fontName="Helvetica-Bold", fontSize=10.5, spaceBefore=8, spaceAfter=5), S("h3", fontName="Helvetica-Bold", fontSize=9, textColor=HexColor(MUTE), spaceAfter=1)
    cell, head = S("c", fontSize=8, leading=11, spaceAfter=0), S("ch", fontSize=8, leading=11, spaceAfter=0, fontName="Helvetica-Bold", textColor=HexColor(MUTE))
    W = A4[0] - 40 * mm
    # Every value is escaped: ReportLab paragraphs parse markup, and record text is user-supplied.
    P = lambda t, s=base: Paragraph(escape(clean(t)).replace("\n", "<br/>"), s)  # noqa: E731
    H = lambda t, s=cell: Paragraph(escape(clean(t))[:1500].replace("\n", "<br/>"), ParagraphStyle("w", parent=s, wordWrap="CJK" if len(max(clean(t).split() or [""], key=len)) > 28 else None))  # noqa: E731

    TAG = {"": "%s", "b": "<b>%s</b>", "i": "<i>%s</i>", "c": '<font face="Courier">%s</font>'}
    kinds = {"p": base, "h": S("mh", fontName="Helvetica-Bold", spaceBefore=4, spaceAfter=3), "quote": S("mq", leftIndent=10, textColor=HexColor(MUTE)), "code": S("mc", fontSize=8, leading=11, leftIndent=6, wordWrap="CJK")}
    def M(t) -> list[Any]:
        """Formatted record text. Runs are escaped before any markup is added."""
        out = []
        for b in blocks(clean(t)):
            html = "".join(TAG[r.style] % (escape(r.text).replace("  ", "&nbsp; ") if b.kind == "code" else escape(r.text)) for r in b.runs).replace("\n", "<br/>")
            if b.kind == "li": out.append(Paragraph(html, S("ml", leftIndent=14 + 12 * b.depth + (6 if len(b.mark) > 2 else 0), bulletIndent=2 + 12 * b.depth, spaceAfter=2), bulletText=b.mark))
            else: out.append(Paragraph(html or "&nbsp;", kinds[b.kind]))
        return out

    class BarsF(Flowable):
        def __init__(self, b: Bars): super().__init__(); self.b = b
        def wrap(self, w, h): self.w = w; return w, 14 * len(self.b.data) + 4
        def draw(self):
            top = max([v for _, v in self.b.data] + [1]); c = self.canv
            for i, (n, v) in enumerate(self.b.data):
                y = 14 * (len(self.b.data) - i - 1) + 4; c.setFont("Helvetica", 8); c.setFillColor(HexColor(INK)); c.drawString(0, y, clean(n)[:34])
                bar = (self.w - 190) * v / top; c.setFillColor(HexColor(SEVERITY.get(n.lower(), CYAN))); c.rect(130, y - 1, max(bar, 0), 8, stroke=0, fill=1); c.setFillColor(HexColor(INK)); c.drawString(136 + bar, y, f"{v:g}{self.b.unit}")

    class Doc(BaseDocTemplate):
        def afterFlowable(self, f):
            if getattr(f, "toc", None): self.canv.bookmarkPage(f.toc); self.canv.addOutlineEntry(f.getPlainText(), f.toc, 0); self.notify("TOCEntry", (0, f.getPlainText(), self.page, f.toc))

    def mark(c, x, y, s):
        c.saveState(); c.translate(x, y); c.scale(s, s); p = c.beginPath()
        for i, (a, b) in enumerate([(2, 20), (30, 20), (30, 15), (21, 15), (21, 11), (26, 7), (26, 4), (7, 4), (7, 7), (12, 11), (12, 15)]): (p.lineTo if i else p.moveTo)(a, b)
        p.curveTo(8, 15, 4, 17, 2, 20); p.close(); c.setFillColor(HexColor("#F5F7FA")); c.drawPath(p, stroke=0, fill=1); c.setFillColor(HexColor("#00D9FF")); c.rect(13, 23, 12, 3, stroke=0, fill=1); c.restoreState()

    def cover(c, d):
        c.saveState(); c.setFillColor(HexColor("#080A0F")); c.rect(0, A4[1] * .42, A4[0], A4[1] * .58, stroke=0, fill=1); mark(c, 20 * mm, A4[1] - 42 * mm, 1.1)
        c.setFillColor(HexColor("#F5F7FA")); c.setFont("Helvetica-Bold", 13); c.drawString(35 * mm, A4[1] - 37.5 * mm, "BLACKFORGE"); c.restoreState()
    def page(c, d):
        c.saveState(); c.setFont("Helvetica", 7.5); c.setFillColor(HexColor(MUTE)); c.drawString(20 * mm, 11 * mm, f"{clean(r.title)[:80]}  |  {r.generated_at:%d %b %Y %H:%M} UTC"); c.drawRightString(A4[0] - 20 * mm, 11 * mm, str(d.page))
        if r.contains_demo: c.drawCentredString(A4[0] / 2, A4[1] - 11 * mm, DEMO)
        c.restoreState()

    buf = io.BytesIO(); doc = Doc(buf, pagesize=A4, title=clean(r.title), author=clean(r.author), subject=r.kind)
    doc.addPageTemplates([PageTemplate("cover", [Frame(20 * mm, 20 * mm, W, A4[1] - 100 * mm, 0, 0, 0, 0)], onPage=cover), PageTemplate("page", [Frame(20 * mm, 20 * mm, W, A4[1] - 40 * mm, 0, 0, 0, 0)], onPage=page)])
    white = S("ct", fontName="Helvetica-Bold", fontSize=28, leading=33, textColor=HexColor("#F5F7FA"), spaceAfter=8); sub = S("cs", fontSize=12, leading=17, textColor=HexColor("#A9B3C4"))
    title = [P(r.kind, sub), P(r.title, white), P(r.subtitle, sub) if r.subtitle else Spacer(1, 1)]; used = sum(f.wrap(W, 999)[1] + 8 for f in title)
    out: list[Any] = [Spacer(1, 20 * mm), *title, Spacer(1, max(10, (A4[1] * .58 - 100 * mm) + 40 * mm - used)), *[x for k, v in (("Prepared for", r.organisation), ("Prepared by", r.author), ("Generated", r.generated_at)) for x in (P(k, h3), P(v))]]
    if r.contains_demo: out.append(P(DEMO, S("demo", textColor=HexColor(SEVERITY["critical"]), fontName="Helvetica-Bold")))
    toc = TableOfContents(); toc.levelStyles = [S("t", spaceAfter=3)]
    out += [NextPageTemplate("page"), PageBreak(), P("Contents", h1), toc, PageBreak()]
    n = 0
    def heading(t):
        nonlocal n; n += 1; p = P(t, h1); p.toc = f"s{n}"; return p
    out += [heading("Executive summary"), *M(r.summary)] + ([P(r.notice, S("n", textColor=HexColor(MUTE)))] if r.notice else [])
    for s in r.sections:
        out += [Spacer(1, 12), CondPageBreak(45 * mm), heading(s.title)]
        for b in s.blocks:
            if isinstance(b, Text): out += M(b.body)
            elif isinstance(b, Bars): out.append(KeepTogether([P(b.title, h2), BarsF(b), Spacer(1, 6)]))
            elif isinstance(b, Facts):
                if b.rows: out.append(T([[H(k, head), H(v)] for k, v in b.rows], [W * .28, W * .72], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, -1), .4, HexColor(LINE)), ("LEFTPADDING", (0, 0), (-1, -1), 0)])))
            elif isinstance(b, Table):
                out.append(P(b.title, h2))
                if not b.rows: out.append(P("Nothing recorded.", S("e", textColor=HexColor(MUTE)))); continue
                w = [W * x for x in (b.widths or [1 / len(b.columns)] * len(b.columns))]
                out.append(T([[H(c, head) for c in b.columns], *[[H("" if v is None else v) for v in row] for row in b.rows]], w, repeatRows=1, splitInRow=1, style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, 0), .8, HexColor(MUTE)), ("LINEBELOW", (0, 1), (-1, -1), .4, HexColor(LINE)), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 7)])))
            elif isinstance(b, Item):
                out += [CondPageBreak(35 * mm), P(b.title, h2)]
                if b.severity: out.append(P(f"{words(b.severity)} severity", S("sv", textColor=HexColor(SEVERITY.get(b.severity, MUTE)), fontName="Helvetica-Bold", fontSize=9)))
                if b.facts: out.append(T([[H(k, head), H(v)] for k, v in b.facts], [W * .28, W * .72], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 1), ("BOTTOMPADDING", (0, 0), (-1, -1), 1)])))
                for t, body in b.sections: out += [Spacer(1, 4), P(t, h3), *M(body)]
    doc.multiBuild(out)
    return buf.getvalue()


def docx(r: Report) -> bytes:
    from docx import Document
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor
    d = Document(); d.styles["Normal"].font.name = "Arial"; d.styles["Normal"].font.size = Pt(10); d.core_properties.title = clean(r.title)[:250]; d.core_properties.author = clean(r.author)[:250]
    fresh = OxmlElement("w:updateFields"); fresh.set(qn("w:val"), "true"); d.settings.element.append(fresh)  # Word offers to fill in the contents page on opening.

    def rich(t) -> None:
        for b in blocks(clean(t)):
            p = d.add_paragraph()
            if b.kind == "li": p.paragraph_format.left_indent = Pt(18 + 14 * b.depth); p.paragraph_format.first_line_indent = Pt(-14); p.paragraph_format.space_after = Pt(2); p.add_run(b.mark + "\t")
            if b.kind in ("quote", "code"): p.paragraph_format.left_indent = Pt(12)
            for r_ in b.runs:
                x = p.add_run(r_.text); x.bold = True if r_.style == "b" or b.kind == "h" else None; x.italic = True if r_.style == "i" or b.kind == "quote" else None
                if r_.style == "c": x.font.name = "Courier New"; x.font.size = Pt(9)
    d.add_paragraph("BLACKFORGE"); d.add_heading(clean(r.title), 0); d.add_paragraph(r.kind + (f": {clean(r.subtitle)}" if r.subtitle else ""))
    for k, v in (("Prepared for", r.organisation), ("Prepared by", r.author), ("Generated", r.generated_at)): d.add_paragraph(f"{k}: {clean(v)}")
    if r.contains_demo: d.add_paragraph().add_run(DEMO).bold = True
    d.add_page_break(); d.add_heading("Contents", 1); p = d.add_paragraph(); run = p.add_run()  # Word fills this field in when the document opens.
    for kind, text in (("begin", None), (None, 'TOC \\o "1-1" \\h \\z \\u'), ("separate", None), ("t", "Right-click and choose Update Field to build the contents list."), ("end", None)):
        el = OxmlElement("w:t" if kind == "t" else "w:fldChar" if kind else "w:instrText")
        if kind in ("begin", "separate", "end"): el.set(qn("w:fldCharType"), kind)
        else: el.set(qn("xml:space"), "preserve"); el.text = text
        run._r.append(el)
    d.add_page_break(); d.add_heading("Executive summary", 1); rich(r.summary)
    if r.notice: d.add_paragraph().add_run(r.notice).italic = True
    def grid(columns, rows):
        t = d.add_table(rows=1, cols=len(columns)); t.style = "Light List Accent 1"
        for i, c in enumerate(columns): t.rows[0].cells[i].text = c
        for row in rows:
            cells = t.add_row().cells
            for i, v in enumerate(row): cells[i].text = clean(v) if v is not None else ""
        d.add_paragraph()
    for s in r.sections:
        d.add_heading(s.title, 1)
        for b in s.blocks:
            if isinstance(b, Text): rich(b.body)
            elif isinstance(b, Facts): grid(["Field", "Value"], [[k, label(v)] for k, v in b.rows])
            elif isinstance(b, Bars): d.add_heading(b.title, 2); grid(["Category", "Count"], [[k, f"{v:g}{b.unit}"] for k, v in b.data])
            elif isinstance(b, Table): d.add_heading(b.title, 2); grid(b.columns, b.rows) if b.rows else d.add_paragraph("Nothing recorded.")
            elif isinstance(b, Item):
                d.add_heading(clean(b.title), 2)
                if b.severity: x = d.add_paragraph().add_run(f"{words(b.severity)} severity"); x.bold = True; x.font.color.rgb = RGBColor.from_string(SEVERITY.get(b.severity, MUTE)[1:])
                for k, v in b.facts: d.add_paragraph(f"{k}: {clean(v)}")
                for t, body in b.sections: d.add_heading(t, 3); rich(body)
    buf = io.BytesIO(); d.save(buf); return buf.getvalue()


def csv_(r: Report) -> bytes:
    """Tables one after another. Leading =, +, - and @ are neutralised so a spreadsheet cannot run them as formulas."""
    safe = lambda v: (lambda s: "'" + s if s and s[0] in "=+-@\t\r" and not s.lstrip("-").replace(".", "", 1).isdigit() else s)("" if v is None else clean(v))  # noqa: E731
    out = io.StringIO(); w = csv.writer(out); w.writerow(["Report", safe(r.title)]); w.writerow(["Generated", label(r.generated_at)])
    if r.contains_demo: w.writerow(["Notice", DEMO])
    w.writerow(["Summary", safe(r.summary)])
    for s in r.sections:
        for b in s.blocks:
            if isinstance(b, Table): w.writerows([[], [safe(f"{s.title}: {b.title}")], b.columns, *[[safe(v) for v in row] for row in b.rows]])
            elif isinstance(b, Bars): w.writerows([[], [f"{s.title}: {b.title}"], *[[safe(k), v] for k, v in b.data]])
            elif isinstance(b, Facts): w.writerows([[], [s.title], *[[k, safe(v)] for k, v in b.rows]])
            elif isinstance(b, Item): w.writerows([[], [safe(b.title), b.severity or ""], *[[k, safe(v)] for k, v in [*b.facts, *b.sections]]])
    return ("\ufeff" + out.getvalue()).encode()


def json_(r: Report) -> bytes:
    d = asdict(r)
    for s, src in zip(d["sections"], r.sections, strict=True):
        for b, x in zip(s["blocks"], src.blocks, strict=True): b["kind"] = type(x).__name__.lower()
    return json.dumps(d, default=lambda v: v.isoformat() if hasattr(v, "isoformat") else str(v), indent=2, ensure_ascii=False).encode()


RENDERERS = {"pdf": (pdf, "application/pdf"), "docx": (docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), "csv": (csv_, "text/csv"), "json": (json_, "application/json")}
