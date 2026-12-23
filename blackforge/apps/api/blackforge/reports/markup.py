"""Just enough Markdown for printed reports: headings, lists, quotes, code, bold, italic and links.

It returns plain data, so each renderer escapes and styles the text itself. Anything not recognised is kept as typed.
"""
import re
from typing import NamedTuple

_INLINE = re.compile(r"`([^`\n]+)`|\*\*(?=\S)(.+?)(?<=\S)\*\*|(?<![\w*])\*(?=[^\s*])([^*\n]*[^\s*])\*(?![\w*])|(?<!\w)_(?=[^\s_])([^_\n]*[^\s_])_(?!\w)|!\[([^\]\n]*)\]\([^)\s]+\)|\[([^\]\n]+)\]\(([^)\s]+)\)|\[\[([^\]\n]{1,255})\]\]")
_ITEM = re.compile(r"^(\s*)([-*+]|\d{1,3}[.)])\s+(?:\[([ xX])\]\s+)?(.*)$")


class Run(NamedTuple):
    text: str
    style: str = ""  # "", "b", "i" or "c" (code)


class Block(NamedTuple):
    kind: str  # "p", "h", "li", "quote" or "code"
    runs: list[Run]
    mark: str = ""
    depth: int = 0


def inline(text: str) -> list[Run]:
    out, at = [], 0
    for m in _INLINE.finditer(text):
        if m.start() > at: out.append(Run(text[at:m.start()]))
        code, bold, star, under, alt, label, url, wiki = m.groups()
        if code: out.append(Run(code, "c"))
        elif bold: out.append(Run(bold, "b"))
        elif star or under: out.append(Run(star or under, "i"))
        elif label: out.append(Run(label if label == url else f"{label} ({url})"))
        elif alt or wiki: out.append(Run(alt or wiki))
        at = m.end()
    if text[at:]: out.append(Run(text[at:]))
    return out


def blocks(text: str) -> list[Block]:
    out: list[Block] = []; para: list[str] = []; code: list[str] | None = None

    def flush() -> None:
        if para: out.append(Block("p", inline("\n".join(para)))); para.clear()
    for line in text.replace("\r\n", "\n").split("\n"):
        if re.match(r"^\s*(```|~~~)", line):
            if code is None: flush(); code = []
            else: out.append(Block("code", [Run("\n".join(code), "c")])); code = None
        elif code is not None: code.append(line)
        elif not line.strip() or re.match(r"^\s*([-*_])(\s*\1){2,}\s*$", line): flush()
        elif m := re.match(r"^#{1,6}\s+(.+?)\s*#*$", line): flush(); out.append(Block("h", inline(m[1])))
        elif m := _ITEM.match(line):
            flush(); mark = m[2] if m[2][0].isdigit() else "\u2022"
            if m[3]: mark = "[x]" if m[3] in "xX" else "[ ]"
            out.append(Block("li", inline(m[4]), mark, min(len(m[1].expandtabs(4)) // 2, 4)))
        elif m := re.match(r"^\s*>\s?(.*)$", line): flush(); out.append(Block("quote", inline(m[1])))
        else: para.append(line)
    flush()
    if code: out.append(Block("code", [Run("\n".join(code), "c")]))
    return out
