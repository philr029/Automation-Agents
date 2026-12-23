"""Blackforge analysis engines: a pure library with no database or web-framework imports.

Names are loaded on first use, so the sandboxed parser process imports only what it needs.
Use the ``*_isolated`` functions for anything a user uploaded.
"""

# ruff: noqa: F401 - the imports below exist for type checkers; __getattr__ loads the real ones
from __future__ import annotations

from importlib import import_module
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from ._common import ParseFailure
    from .detections import RULES, Detection, Evidence, Rule, run_detections
    from .intel import (
        Advisory,
        AttackCatalog,
        FetchResult,
        FetchState,
        SourceError,
        fetch_attack,
        fetch_kev,
        fetch_msrc,
        fetch_ncsc,
        fetch_nvd,
        make_client,
    )
    from .logs import Event, ParseResult, detect_format, parse_log, parse_log_isolated
    from .msft import (
        GRAPH_PERMISSIONS,
        ReportData,
        TenantDashboard,
        build_dashboard,
        normalise_report,
        normalise_report_isolated,
        synthetic_tenant,
    )
    from .pcap import PcapSummary, summarise_pcap, summarise_pcap_isolated
    from .samples import SAMPLES, build_sample, write_samples
    from .sandbox import ParserError, SandboxError, SandboxLimit, SandboxTimeout, run_isolated, sandbox_status

_EXPORTS = {
    "_common": ("ParseFailure",),
    "detections": ("RULES", "Detection", "Evidence", "Rule", "run_detections"),
    "intel": (
        "Advisory", "AttackCatalog", "FetchResult", "FetchState", "SourceError", "fetch_attack", "fetch_kev",
        "fetch_msrc", "fetch_ncsc", "fetch_nvd", "make_client",
    ),
    "logs": ("Event", "ParseResult", "detect_format", "parse_log", "parse_log_isolated"),
    "msft": (
        "GRAPH_PERMISSIONS", "ReportData", "TenantDashboard", "build_dashboard", "normalise_report",
        "normalise_report_isolated", "synthetic_tenant",
    ),
    "pcap": ("PcapSummary", "summarise_pcap", "summarise_pcap_isolated"),
    "samples": ("SAMPLES", "build_sample", "write_samples"),
    "sandbox": (
        "ParserError", "SandboxError", "SandboxLimit", "SandboxTimeout", "run_isolated", "sandbox_status",
    ),
}  # fmt: skip
_SOURCE = {name: module for module, names in _EXPORTS.items() for name in names}
__all__ = sorted(_SOURCE)  # noqa: PLE0605


def __getattr__(name: str) -> Any:
    if name not in _SOURCE:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    value = getattr(import_module(f"{__name__}.{_SOURCE[name]}"), name)
    globals()[name] = value
    return value


def __dir__() -> list[str]:
    return __all__
