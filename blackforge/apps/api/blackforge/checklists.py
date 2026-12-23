"""Starting checklists, written for this project. Phase names follow the public standards; the wording is ours."""
PTES = [("Pre-engagement", ["Confirm written authorisation and signatory", "Agree scope, exclusions and testing windows", "Record emergency contacts and stop conditions", "Agree how sensitive data will be handled"]),
        ("Intelligence gathering", ["Collect client-supplied documentation", "Reconcile the asset list with the client", "Record assumptions and gaps"]),
        ("Threat modelling", ["Identify the assets that matter most to the business", "Note likely threat actors and motives", "Prioritise what to examine first"]),
        ("Vulnerability analysis", ["Record each candidate weakness with evidence", "Remove false positives and note why", "Score confirmed findings with CVSS"]),
        ("Validation", ["Confirm findings within the agreed rules of engagement", "Capture evidence for each confirmed finding", "Record anything left behind on a system"]),
        ("Post-assessment", ["Confirm test accounts and artefacts are removed", "Notify the client of critical findings straight away"]),
        ("Reporting", ["Write the executive summary", "Have the report peer reviewed", "Deliver the report over an agreed secure channel", "Agree retest dates"])]
WSTG = [("Information gathering", ["Map entry points and roles", "Record frameworks and versions disclosed"]), ("Configuration", ["Review TLS and security headers", "Review file handling and old content", "Review HTTP methods"]),
        ("Identity and authentication", ["Review account provisioning", "Review lockout, reset and MFA behaviour", "Review credential transport"]), ("Authorisation", ["Check access between roles", "Check access between tenants or users"]),
        ("Session management", ["Review cookie attributes", "Review session expiry and logout", "Review CSRF protection"]), ("Input handling", ["Review output encoding", "Review query construction", "Review file and XML parsing"]),
        ("Error handling and cryptography", ["Review error detail exposed to users", "Review algorithms and key handling"]), ("Business logic", ["Check workflow order can’t be skipped", "Check limits and quotas"]), ("Client side", ["Review browser storage", "Review cross-origin sharing"])]
NIST = [("Planning", ["Record objectives and assessment type", "Confirm authorisation and rules of engagement", "Agree logistics and data handling"]), ("Review techniques", ["Review documentation", "Review logs", "Review rule sets", "Review system configuration"]),
        ("Identification and analysis", ["Reconcile the asset inventory", "Analyse supplied vulnerability results"]), ("Validation", ["Confirm findings and rate their severity"]), ("Post-testing", ["Recommend mitigations", "Write the report", "Track remediation"])]
TEMPLATES = {"ptes": ("PTES phases", PTES), "owasp_wstg": ("OWASP WSTG areas", WSTG), "nist_800_115": ("NIST SP 800-115 phases", NIST)}
