"""CVSS v3.0/3.1 base score, following the FIRST specification (section 7.1, roundup from appendix A)."""
W = {"AV": {"N": .85, "A": .62, "L": .55, "P": .2}, "AC": {"L": .77, "H": .44}, "UI": {"N": .85, "R": .62},
     "C": {"H": .56, "L": .22, "N": 0}, "I": {"H": .56, "L": .22, "N": 0}, "A": {"H": .56, "L": .22, "N": 0}}
PR = {"U": {"N": .85, "L": .62, "H": .27}, "C": {"N": .85, "L": .68, "H": .5}}


def score(vector: str) -> float:
    prefix, *parts = vector.strip().split("/")
    if prefix not in ("CVSS:3.0", "CVSS:3.1"): raise ValueError("Enter a CVSS v3.0 or v3.1 vector, for example CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H")
    m: dict[str, str] = {}
    for p in parts:
        k, _, v = p.partition(":")
        if k in m: raise ValueError(f"{k} appears twice in the CVSS vector")
        m[k] = v
    try:
        scope = m["S"]; pr = PR[scope][m["PR"]]
        expl = 8.22 * W["AV"][m["AV"]] * W["AC"][m["AC"]] * pr * W["UI"][m["UI"]]
        iss = 1 - (1 - W["C"][m["C"]]) * (1 - W["I"][m["I"]]) * (1 - W["A"][m["A"]])
    except KeyError as e: raise ValueError(f"The CVSS vector is missing or has an invalid value for {e.args[0]}") from None
    impact = 6.42 * iss if scope == "U" else 7.52 * (iss - .029) - 3.25 * (iss - .02) ** 15
    if impact <= 0: return 0.0
    raw = min((1 if scope == "U" else 1.08) * (impact + expl), 10)
    n = round(raw * 100_000)
    return n / 100_000 if n % 10_000 == 0 else (n // 10_000 + 1) / 10
