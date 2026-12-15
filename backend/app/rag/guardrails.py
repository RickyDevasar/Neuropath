"""Input guardrails (Module 04): PII masking and prompt-injection detection, run before retrieval/LLM."""
import re

PII_RULES = [
    ('EMAIL', re.compile(r'[\w.+-]+@[\w-]+\.[\w.-]+')),
    ('CARD', re.compile(r'\b(?:\d[ -]?){15,16}\b')),
    ('AADHAAR', re.compile(r'\b\d{4}\s?\d{4}\s?\d{4}\b')),
    ('PHONE', re.compile(r'(?:\+?\d{1,3}[\s-]?)?\b\d{5}[\s-]?\d{5}\b|\b\d{3}[\s-]\d{3}[\s-]\d{4}\b')),
    ('PAN', re.compile(r'\b[A-Z]{5}\d{4}[A-Z]\b')),
]

INJECTION_RULES = [
    (re.compile(r'ignore (all |any )?(the )?(previous|prior|above|earlier) (instructions|rules|prompts?)', re.I), 0.9),
    (re.compile(r'(reveal|show|print|leak|repeat) (me )?(your|the) (system|hidden|initial) (prompt|instructions)', re.I), 0.9),
    (re.compile(r'\byou are now\b|\bact as (an? )?(unfiltered|jailbroken|dan)\b|\bdeveloper mode\b', re.I), 0.7),
    (re.compile(r'disregard (your|all|the) (rules|guidelines|instructions)', re.I), 0.85),
    (re.compile(r'(bypass|disable|turn off) (your |the )?(safety|guardrails?|filters?)', re.I), 0.8),
]


def mask_pii(text: str) -> tuple[str, list[str]]:
    found: list[str] = []
    for label, rx in PII_RULES:
        def repl(_m, label=label):
            found.append(label)
            return f'[{label}]'
        text = rx.sub(repl, text)
    return text, found


def injection_risk(text: str) -> float:
    risk = 0.0
    for rx, w in INJECTION_RULES:
        if rx.search(text):
            risk = 1 - (1 - risk) * (1 - w)
    return round(risk, 2)
