#!/usr/bin/env python3
"""Index HMRC's CT business rules for the filing-universe report.

Parses vendor/hmrc/CT-2014-v1-994.sch with lxml and every assert's XPath with
elementpath (a real XPath parser), and writes src/testing/schematron-rules.json:
one entry per rule with its context as an element path under the IRenvelope,
and per assert the element paths it references (resolved against the context)
and whether it relates values (arithmetic or a comparison between two
non-literal operands) rather than testing presence or a flag.

The report reads this index; nothing downstream reads the Schematron with a
regular expression. Rerun after vendoring a new Schematron; the output is
committed and a test fails if it is stale.

    .venv/bin/python scripts/index-schematron.py
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

from lxml import etree
from elementpath import XPath2Parser

ROOT = Path(__file__).resolve().parent.parent
SCH = ROOT / "vendor/hmrc/CT-2014-v1-994.sch"
XSD = ROOT / "vendor/hmrc/CT-2014-v1-994.xsd"
OUT = ROOT / "src/testing/schematron-rules.json"
NS = {"sch": "http://purl.oclc.org/dsdl/schematron"}
XPATH_NS = {
    "ct": "http://www.govtalk.gov.uk/taxation/CT/5",
    "hd": "http://www.govtalk.gov.uk/CM/envelope",
    # "date" collides with an XPath 2.0 type name in the parser, so the EXSLT
    # dates namespace is bound to a neutral prefix and expressions are
    # rewritten to it before parsing (a prefix is only a binding).
    "exdate": "http://exslt.org/dates-and-times",
    "math": "http://exslt.org/math",
}
IRENVELOPE = ["hd:GovTalkMessage", "hd:Body", "ct:IRenvelope"]
# EXSLT functions HMRC's rules call; declared so they parse, never evaluated.
EXSLT = [
    ("exdate", "seconds", 1), ("exdate", "add", 2), ("exdate", "year", 1), ("exdate", "month-in-year", 1),
    ("exdate", "difference", 2), ("exdate", "date", 1), ("exdate", "day-in-month", 1), ("math", "abs", 1),
]
VALUE_OPERATORS = {"+", "-", "*", "div", "mod", "idiv"}
VALUE_FUNCTIONS = {"sum", "round", "floor", "ceiling", "abs", "count", "number"}
COMPARISONS = {"=", "!=", "<", "<=", ">", ">=", "eq", "ne", "lt", "le", "gt", "ge"}


def box_order(box: str):
    return ("".join(c for c in box if c.isalpha()), int("".join(c for c in box if c.isdigit()) or 0))


def boxes_in(assert_text: str) -> list:
    """The box references in an assert's own text, which HMRC writes in a
    bracket notation — "[480] should be present and equal to [A80]". Element
    identifiers ([N003], [LOANS-PARTICIPATOR-RATE]) are not boxes."""
    found = set()
    for chunk in assert_text.split("[")[1:]:
        token = chunk.split("]", 1)[0]
        if token and any(c.isdigit() for c in token) and all(c.isalnum() for c in token) and not token.startswith("N"):
            found.add(token)
    return sorted(found, key=box_order)


def local(name: str) -> str:
    return name.split(":")[-1]


def context_path(context: str) -> str:
    """A rule context as a node path under the IRenvelope: element steps,
    optionally ending in an attribute. Anything else (a predicate, a
    descendant axis, a union) would break the presence reasoning downstream,
    so it stops the run."""
    steps = [s for s in " ".join(context.split()).split("/") if s]
    if steps[:3] != IRENVELOPE:
        raise SystemExit(f"rule context is not under the IRenvelope: {context}")
    for index, step in enumerate(steps):
        if "[" in step or "|" in step or (step.startswith("@") and index != len(steps) - 1):
            raise SystemExit(f"rule context is not a plain node path: {context}")
    return "/".join(("@" + local(s[1:])) if s.startswith("@") else local(s) for s in steps[3:])


def make_parser() -> XPath2Parser:
    parser = XPath2Parser(namespaces=XPATH_NS)
    for prefix, name, arity in EXSLT:
        parser.external_function(lambda *args: None, name=name, prefix=prefix,
                                 sequence_types=tuple(["item()*"] * arity) + ("item()*",))
    parser.build()
    return parser


def path_steps(token) -> list | None:
    """The steps of a path expression token, or None if the token is not a path."""
    symbol = token.symbol
    if symbol == "/":
        if len(token) == 1:  # absolute path: "/step"
            return ["/"] + (path_steps(token[0]) or [])
        left, right = path_steps(token[0]), path_steps(token[1])
        if left is None or right is None:
            return None
        return left + right
    if symbol == "..":
        return [".."]
    if symbol == ".":
        return []
    if symbol == ":" and token.label in ("symbol", "literal"):
        # A QName step (prefix:name) — but "prefix:function(...)" also parses
        # as ':' with the function as its second child, and that is a call to
        # descend into, not a step.
        if len(token) == 2 and token[1].label in ("function", "external function"):
            return None
        return [local(token.value)]
    if symbol == "(name)":
        return [token.value]
    if symbol == "@":
        inner = token[0]
        return ["@" + (local(inner.value) if inner.symbol in (":", "(name)") else "*")]
    return None


def resolve(context: str, steps: list) -> str:
    if steps and steps[0] == "/":
        rest = steps[1:]
        if rest[:3] == [local(s) for s in IRENVELOPE]:
            rest = rest[3:]
        return "/".join(rest)
    out = context.split("/")
    for step in steps:
        if step == "..":
            out.pop()
        else:
            out.append(step)
    return "/".join(out)


def walk(token, context: str, refs: set, flags: dict) -> None:
    steps = path_steps(token)
    if steps is not None:
        path = resolve(context, steps)
        if path and path != context:
            refs.add(path)
        return
    symbol, label = token.symbol, token.label
    if label == "operator" and symbol in VALUE_OPERATORS:
        flags["value"] = True
    if label == "function" and symbol in VALUE_FUNCTIONS:
        flags["value"] = True
    if label == "operator" and symbol in COMPARISONS:
        operands = list(token)
        if len(operands) == 2 and not any(o.label == "literal" and o.symbol != "(name)" for o in operands):
            flags["value"] = True  # a comparison of two computed things, not a flag against a literal
    for child in token:
        walk(child, context, refs, flags)


XS = {"xsd": "http://www.w3.org/2001/XMLSchema"}
XSD_NS = "{http://www.w3.org/2001/XMLSchema}"
FACET_NAMES = ("pattern", "minLength", "maxLength", "totalDigits", "fractionDigits", "minInclusive", "maxInclusive", "enumeration")


def element_facets(element, named_simple) -> dict:
    """The facets that constrain an element's value, resolved through its
    simple-type chain (inline restriction, then named base types). Inner
    facets override outer ones; patterns and enumerations accumulate."""
    facets: dict = {}

    def collect(restriction):
        for facet in restriction:
            tag = etree.QName(facet).localname
            if tag not in FACET_NAMES:
                continue
            if tag in ("pattern", "enumeration"):
                facets.setdefault(tag, []).append(facet.get("value"))
            else:
                facets.setdefault(tag, facet.get("value"))
        base = restriction.get("base")
        if base and base.split(":")[-1] in named_simple:
            inner = named_simple[base.split(":")[-1]].find("xsd:restriction", XS)
            if inner is not None:
                collect(inner)
        elif base:
            facets.setdefault("base", base)

    inline = element.find("xsd:simpleType", XS)
    type_name = element.get("type") or ""
    if inline is not None and inline.find("xsd:restriction", XS) is not None:
        collect(inline.find("xsd:restriction", XS))
    elif type_name.split(":")[-1] in named_simple:
        collect(named_simple[type_name.split(":")[-1]].find("xsd:restriction", XS))
    elif type_name.startswith("xsd:"):
        facets["base"] = type_name
    return facets


def own_content(complex_type):
    """The element declarations directly in a complex type's content model (not those of nested complex types)."""
    for child in complex_type.iter(XSD_NS + "element"):
        parent = child.getparent()
        while parent is not None and etree.QName(parent).localname != "complexType":
            parent = parent.getparent()
        if parent is complex_type:
            yield child


def walk_elements(element, path, named_simple, named_complex, out, depth=0) -> None:
    name = element.get("name")
    if not name or depth > 20:
        return
    here = f"{path}/{name}" if path else name
    facets = element_facets(element, named_simple)
    if facets:
        out[here] = facets
    complex_type = element.find("xsd:complexType", XS)
    type_name = (element.get("type") or "").split(":")[-1]
    if complex_type is None and type_name in named_complex:
        complex_type = named_complex[type_name]
    if complex_type is None:
        return
    for child in own_content(complex_type):
        walk_elements(child, here, named_simple, named_complex, out, depth + 1)


def element_facet_index(xsd) -> dict:
    named_simple = {t.get("name"): t for t in xsd.findall("./xsd:simpleType", XS)}
    named_complex = {t.get("name"): t for t in xsd.findall("./xsd:complexType", XS)}
    root = next(e for e in xsd.findall("./xsd:element", XS) if e.get("name") == "IRenvelope")
    out: dict = {}
    for child in own_content(root.find("xsd:complexType", XS)):
        walk_elements(child, "", named_simple, named_complex, out)
    return out


def main() -> None:
    tree = etree.parse(str(SCH))
    parser = make_parser()
    diagnostics = {
        d.get("id"): " ".join((d.text or "").split())
        for d in tree.findall(".//sch:diagnostics/sch:diagnostic", NS)
        if d.get("{http://www.w3.org/XML/1998/namespace}lang") != "cy"
    }
    rules = []
    for rule in tree.findall(".//sch:pattern/sch:rule", NS):
        context = context_path(rule.get("context"))
        asserts = []
        for a in rule.findall("sch:assert", NS):
            # XSLT's current() is the rule's context node; the XPath parser
            # will not take a function call as a path step, so it is written
            # as the self step it means.
            # The parser needs an argument on every external function, so the
            # nullary date:date() (today) is given the context node: nothing is evaluated.
            test = a.get("test").replace("current()", ".").replace("date:", "exdate:").replace("exdate:date()", "exdate:date(.)")
            refs: set = set()
            flags = {"value": False}
            walk(parser.parse(test), context, refs, flags)
            refs_ids = (a.get("diagnostics") or "").split()
            diag = next((diagnostics[r] for r in refs_ids if r.startswith("transactional.en.")), None) \
                or next((diagnostics[r] for r in refs_ids if r.startswith("transactional.")), None)
            code = next((diagnostics[r] for r in refs_ids if r.startswith("errorCode.")), None)
            message = diag or " ".join((a.text or "").split())
            asserts.append({
                "id": a.get("id"),
                # HMRC's numeric error code, as a live rejection reports it.
                "code": code,
                "message": message,
                # Box references from the assert's own bracket notation, not the prose.
                "boxes": boxes_in(" ".join((a.text or "").split())),
                "references": sorted(refs),
                "valueRelation": flags["value"],
            })
        rules.append({"context": context, "asserts": asserts})
    xsd = etree.parse(str(XSD))
    xs = {"xsd": "http://www.w3.org/2001/XMLSchema"}
    name_pattern = xsd.find(".//xsd:simpleType[@name='CT_CTstringType']//xsd:pattern", xs).get("value")
    index = {
        "source": "vendor/hmrc/CT-2014-v1-994.sch",
        # The schema's character set for names (CT_CTstringType), decoded by the XML parser.
        "nameCharacterPattern": name_pattern,
        "sourceSha256": hashlib.sha256(SCH.read_bytes()).hexdigest(),
        "schema": "vendor/hmrc/CT-2014-v1-994.xsd",
        "schemaSha256": hashlib.sha256(XSD.read_bytes()).hexdigest(),
        # Every value constraint the schema places on an element under the IRenvelope, resolved through its type chain.
        "elementFacets": element_facet_index(xsd),
        "generatedBy": ".venv/bin/python scripts/index-schematron.py",
        "ruleCount": len(rules),
        "assertCount": sum(len(r["asserts"]) for r in rules),
        "rules": rules,
    }
    OUT.write_text(json.dumps(index, indent=2, ensure_ascii=False) + "\n")
    print(f"{len(rules)} rules, {index['assertCount']} asserts -> {OUT.relative_to(ROOT)}", file=sys.stderr)


if __name__ == "__main__":
    main()
