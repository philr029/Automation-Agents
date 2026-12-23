from blackforge.reports.markup import Run, blocks, inline


def test_inline():
    assert inline("a **b** `c*d*` *e*") == [Run("a "), Run("b", "b"), Run(" "), Run("c*d*", "c"), Run(" "), Run("e", "i")]
    assert inline("[NCSC](https://ncsc.gov.uk) [[Note]]") == [Run("NCSC (https://ncsc.gov.uk)"), Run(" "), Run("Note")]


def test_ordinary_text_is_untouched():
    for t in ("snake_case_name and 2 * 3 * 4", "C:\\temp\\*.log", "a_b", "<script>alert(1)</script>", "**open"): assert inline(t) == [Run(t)]


def test_blocks():
    b = blocks("# Title\ntext\nmore\n- one\n  - two\n3. three\n- [x] done\n\n```\n- raw **x**\n```\n> said")
    assert [(x.kind, x.mark, x.depth) for x in b] == [("h", "", 0), ("p", "", 0), ("li", "\u2022", 0), ("li", "\u2022", 1), ("li", "3.", 0), ("li", "[x]", 0), ("code", "", 0), ("quote", "", 0)]
    assert b[1].runs == [Run("text\nmore")] and b[6].runs == [Run("- raw **x**", "c")]
    assert blocks("```\nunclosed")[0].kind == "code" and blocks("") == []
