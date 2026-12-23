"""A report is a list of blocks, so every format renders the same facts."""
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


@dataclass
class Table: title: str; columns: list[str]; rows: list[list[Any]]; widths: list[float] | None = None
@dataclass
class Bars: title: str; data: list[tuple[str, float]]; unit: str = ""
@dataclass
class Text: body: str
@dataclass
class Facts: rows: list[tuple[str, Any]]
@dataclass
class Item: title: str; severity: str | None; facts: list[tuple[str, Any]]; sections: list[tuple[str, str]]
@dataclass
class Section: title: str; blocks: list[Table | Bars | Text | Facts | Item] = field(default_factory=list)


@dataclass
class Report:
    title: str; kind: str; organisation: str; author: str; generated_at: datetime
    subtitle: str = ""; summary: str = ""; sections: list[Section] = field(default_factory=list); notice: str = ""; contains_demo: bool = False
