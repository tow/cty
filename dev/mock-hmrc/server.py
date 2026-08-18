#!/usr/bin/env python3
"""Local mock of HMRC's Transaction Engine, for developing and testing the
submit/poll/delete cycle without SDST test credentials.

Adapted from the `ct600` project's test_service.py, Copyright (C) 2020-2026
Cyberapocalypse Limited, GPL-3.0 (https://github.com/cybermaggedon/ct600).
Changes from upstream: serves /submission on one port; validates against the
current v1.994 schema from ../../vendor/hmrc; IRmark verification is STRICT
(an invalid IRmark returns an error response, as HMRC would) — upstream ran
with it disabled because of a decode bug, fixed in our vendored ct600 package;
received files land in ./received next to this file.

Run:  pip install aiohttp lxml xmlschema && python3 -u server.py
Then build the app with `cargo tauri dev --features mock` (or run the Rust
e2e test) — the mock endpoint is http://localhost:8081/submission.
"""

import asyncio
import base64
import copy
import os
import sys
import time
import xml.etree.ElementTree as ET

from aiohttp import web
import lxml.etree as lxml_ET

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from ct600.govtalk import (  # noqa: E402
    GovTalkDeleteRequest,
    GovTalkDeleteResponse,
    GovTalkMessage,
    GovTalkSubmissionAcknowledgement,
    GovTalkSubmissionError,
    GovTalkSubmissionPoll,
    GovTalkSubmissionRequest,
    GovTalkSubmissionResponse,
    sr_Message,
    sr_SuccessResponse,
)
from ct600.ixbrl import get_values  # noqa: E402

SVC_ENDPOINT = "http://localhost:8081/submission"
CT5_NS = "http://www.govtalk.gov.uk/taxation/CT/5"
SCHEMA_DIR = os.path.join(HERE, "..", "..", "vendor", "hmrc")
RECEIVED = os.path.join(HERE, "received")
os.makedirs(RECEIVED, exist_ok=True)

try:
    from lxml import isoschematron

    print("Loading business rules (Schematron)...")
    business_rules = isoschematron.Schematron(
        lxml_ET.parse(os.path.join(SCHEMA_DIR, "CT-2014-v1-994.sch")),
        store_report=True,
    )
    print("Business rules loaded.")

    # assert id -> (HMRC error code, English message), from the Schematron's
    # own diagnostics, so rejections carry the codes the live gateway sends.
    SCH_NS = {"sch": "http://purl.oclc.org/dsdl/schematron"}
    _sch = lxml_ET.parse(os.path.join(SCHEMA_DIR, "CT-2014-v1-994.sch"))
    _diags = {
        d.get("id"): (d.text or "").strip()
        for d in _sch.findall(".//sch:diagnostics/sch:diagnostic", SCH_NS)
    }
    assert_info = {}
    for a in _sch.findall(".//sch:rule/sch:assert", SCH_NS):
        refs = (a.get("diagnostics") or "").split()
        code = next((_diags[r] for r in refs if r.startswith("errorCode.")), None)
        text = next((_diags[r] for r in refs if r.startswith("transactional.en.")), None)
        if code:
            assert_info[a.get("id")] = (code, text or "")
    print(f"Error-code table: {len(assert_info)} asserts mapped.")
except Exception as e:
    business_rules = None
    assert_info = {}
    print(f"Warning: business rules disabled: {e}")

try:
    import xmlschema

    print("Loading schemas...")
    ct_schema = xmlschema.XMLSchema(
        open(os.path.join(SCHEMA_DIR, "CT-2014-v1-994.xsd"))
    )
    env_schema = xmlschema.XMLSchema(
        os.path.join(SCHEMA_DIR, "envelope-v2-0-HMRC.xsd"),
        base_url=SCHEMA_DIR,
        locations={"http://www.w3.org/2000/09/xmldsig#": "xmldsig-core-schema.xsd"},
    )
    print("Loaded.")
except ImportError:
    ct_schema = env_schema = None
    print("Warning: xmlschema not available, schema validation disabled")


class Submission:
    pass


class Api:
    def __init__(self):
        self.next_corr_id = 123456
        self.submissions = {}

    def error_response(self, msg, num, text):
        print("Return error:", text)
        return GovTalkSubmissionError({
            "class": msg.get("class", ""),
            "correlation-id": msg.get("correlation-id", ""),
            "transaction-id": msg.get("transaction-id", ""),
            "error-number": num,
            "error-type": "fatal",
            "error-text": text,
            "response-endpoint": SVC_ENDPOINT,
            "poll-interval": "1",
        })

    def submission_poll(self, msg):
        corr_id = msg.get("correlation-id", "")
        if corr_id not in self.submissions:
            return self.error_response(msg, "1000", "Correlation ID not recognised")

        if time.time() < self.submissions[corr_id].time + 4:
            return GovTalkSubmissionAcknowledgement({
                "class": msg.get("class", ""),
                "correlation-id": corr_id,
                "transaction-id": msg.get("transaction-id", ""),
                "response-endpoint": SVC_ENDPOINT,
                "poll-interval": "1",
            })

        print(f"Submission {corr_id} processed successfully")
        sr = lxml_ET.Element(sr_SuccessResponse)
        m = lxml_ET.SubElement(sr, sr_Message)
        m.text = "Submission processed successfully"
        m.set("code", "0000")
        return GovTalkSubmissionResponse({
            "class": msg.get("class", ""),
            "correlation-id": corr_id,
            "transaction-id": msg.get("transaction-id", ""),
            "response-endpoint": SVC_ENDPOINT,
            "poll-interval": "1",
            "success-response": sr,
        })

    def delete_request(self, msg):
        corr_id = msg.get("correlation-id", "")
        if corr_id not in self.submissions:
            return self.error_response(msg, "1000", "Correlation ID not recognised")
        del self.submissions[corr_id]
        print(f"Submission {corr_id} deleted")
        return GovTalkDeleteResponse({
            "class": msg.get("class", ""),
            "correlation-id": corr_id,
            "transaction-id": msg.get("transaction-id", ""),
            "response-endpoint": SVC_ENDPOINT,
            "poll-interval": "1",
        })

    def submission_request(self, msg):
        ire = msg.ir_envelope()

        print("\nSubmission received:")
        for xpath, label in [
            (".//ct:CompanyName", "Company"),
            (".//ct:Reference", "UTR"),
            (".//ct:PeriodCovered/ct:From", "Start of period"),
            (".//ct:PeriodCovered/ct:To", "End of period"),
            (".//ct:Turnover/ct:Total", "Turnover"),
            (".//ct:ChargeableProfits", "Profit"),
            (".//ct:TaxPayable", "Tax payable"),
            (".//ct:IRmark", "IRmark"),
        ]:
            for elt in ire.findall(xpath, {"ct": CT5_NS}):
                print("  %-20s: %s" % (label, elt.text))

        # STRICT IRmark verification — the whole point of this mock.
        try:
            msg.verify_irmark()
            print("IRmark is valid.")
        except Exception as e:
            return self.error_response(msg, "2001", f"IRmark invalid: {e}")

        for section, fname in [("Computation", "comps.html"), ("Accounts", "accts.html")]:
            for elt in ire.findall(
                f".//ct:{section}//ct:EncodedInlineXBRLDocument", {"ct": CT5_NS}
            ):
                data = base64.b64decode(elt.text)
                path = os.path.join(RECEIVED, fname)
                open(path, "wb").write(data)
                doc = ET.fromstring(data)
                print(f"Wrote {path} ({len(get_values(doc))} facts)")

        ct_copy = copy.deepcopy(ire)
        ct_path = os.path.join(RECEIVED, "ct.xml")
        open(ct_path, "wb").write(ET.tostring(ct_copy, xml_declaration=True))
        gt_path = os.path.join(RECEIVED, "govtalk.xml")
        open(gt_path, "wb").write(
            ET.tostring(msg.create_message().getroot(), xml_declaration=True)
        )

        if ct_schema:
            try:
                ct_schema.validate(ET.parse(ct_path))
                print("Corporation tax body validates against schema.")
            except Exception as e:
                return self.error_response(msg, "3001", f"CT600 schema violation: {e}")
        if env_schema:
            try:
                env_schema.validate(ET.parse(gt_path).getroot())
                print("Envelope validates against schema.")
            except Exception as e:
                return self.error_response(msg, "3002", f"Envelope schema violation: {e}")

        if business_rules:
            full = lxml_ET.parse(gt_path)
            if business_rules.validate(full):
                print("Business rules pass.")
            else:
                ns = {"svrl": "http://purl.oclc.org/dsdl/svrl"}
                fails = business_rules.validation_report.findall(
                    ".//svrl:failed-assert", ns
                )
                print(f"{len(fails)} business rule failures")
                # One Error per failed assert, carrying the real HMRC error
                # code and message from the Schematron diagnostics (§3.8).
                errors = []
                for f in fails[:25]:
                    code, text = assert_info.get(f.get("id"), (None, None))
                    if not text:
                        text = " ".join("".join(f.itertext()).split())
                    errors.append({
                        "number": code or "3003",
                        "type": "business",
                        "text": text,
                        "location": f.get("location"),
                    })
                resp = self.error_response(
                    msg, "3003", f"Business rule failure ({len(fails)})"
                )
                resp.params["error-type"] = "business"
                resp.params["errors"] = errors
                return resp

        corr_id = "%X" % self.next_corr_id
        self.next_corr_id += 1
        s = Submission()
        s.time = time.time()
        self.submissions[corr_id] = s
        print("Assigned correlation ID", corr_id)

        return GovTalkSubmissionAcknowledgement({
            "class": msg.get("class", ""),
            "correlation-id": corr_id,
            "transaction-id": msg.get("transaction-id", ""),
            "response-endpoint": SVC_ENDPOINT,
            "poll-interval": "1",
        })

    async def post(self, request):
        req = await request.read()
        msg = GovTalkMessage.decode(req)
        try:
            if isinstance(msg, GovTalkSubmissionRequest):
                resp = self.submission_request(msg)
            elif isinstance(msg, GovTalkSubmissionPoll):
                resp = self.submission_poll(msg)
            elif isinstance(msg, GovTalkDeleteRequest):
                resp = self.delete_request(msg)
            else:
                raise RuntimeError("Not implemented.")
        except Exception as e:
            resp = self.error_response(msg, "1000", str(e))
        return web.Response(body=resp.toxml(), content_type="application/xml")

    async def run(self):
        app = web.Application()
        app.router.add_post("/", self.post)
        app.router.add_post("/submission", self.post)
        runner = web.AppRunner(app)
        await runner.setup()
        site = web.TCPSite(runner, "localhost", 8081)
        await site.start()
        print("Mock HMRC Transaction Engine on", SVC_ENDPOINT)
        while True:
            await asyncio.sleep(10)


if __name__ == "__main__":
    asyncio.new_event_loop().run_until_complete(Api().run())
