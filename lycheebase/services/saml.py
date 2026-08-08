"""SAML 2.0 service-provider flow (PRD M1: Okta/Azure AD/generic IdPs).

HTTP-Redirect binding for the AuthnRequest, HTTP-POST binding for the
response. IdPs are configured via the ``SAML_PROVIDERS`` env var:

    {"okta": {"entity_id": "http://www.okta.com/exk...",
              "sso_url": "https://dev-xxxx.okta.com/app/.../sso/saml",
              "idp_cert": "-----BEGIN CERTIFICATE-----\\n...\\n-----END CERTIFICATE-----",
              "nameid_format": "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress"}}

The IdP certificate verifies the XMLDSig signature on the assertion
(signxml). AuthnRequests are unsigned (permitted by the binding); SP signing
can be added when an IdP requires it.
"""

import base64
import os
import zlib
from datetime import datetime, timezone
from typing import Any, cast
from urllib.parse import quote

import defusedxml.ElementTree as ET
from signxml import XMLVerifier

SAML_NS = "urn:oasis:names:tc:SAML:2.0:assertion"
PROTOCOL_NS = "urn:oasis:names:tc:SAML:2.0:protocol"
_DEFAULT_NAMEID = "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress"


def _providers() -> dict[str, dict[str, Any]]:
    try:
        return json_loads(os.environ.get("SAML_PROVIDERS", "{}"))
    except Exception:
        return {}


def json_loads(raw: str) -> dict[str, Any]:
    import json

    return json.loads(raw)


def list_providers() -> list[str]:
    return sorted(_providers())


def get_provider(name: str) -> dict[str, Any]:
    provider = _providers().get(name)
    if not provider:
        raise ValueError(f"unknown saml provider {name!r}")
    return provider


def _xml_escape(text: str) -> str:
    return (
        text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    )


def build_authn_request(provider: dict[str, Any], acs_url: str, request_id: str) -> str:
    """SAML 2.0 AuthnRequest XML (HTTP-Redirect binding, unsigned)."""
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    nameid = provider.get("nameid_format", _DEFAULT_NAMEID)
    return (
        f'<samlp:AuthnRequest xmlns:samlp="{PROTOCOL_NS}" '
        f'xmlns:saml="{SAML_NS}" ID="{request_id}" Version="2.0" '
        f'IssueInstant="{now}" Destination="{_xml_escape(provider["sso_url"])}" '
        f'AssertionConsumerServiceURL="{_xml_escape(acs_url)}" '
        f'ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST">'
        f'<saml:Issuer>{_xml_escape(provider["entity_id"])}</saml:Issuer>'
        f'<samlp:NameIDPolicy Format="{nameid}" AllowCreate="true"/>'
        f"</samlp:AuthnRequest>"
    )


def encode_saml_request(xml: str) -> str:
    """Deflate + base64 (HTTP-Redirect binding)."""
    compressed = zlib.compress(xml.encode("utf-8"))[2:-4]  # strip zlib header
    return quote(base64.b64encode(compressed).decode("ascii"))


def decode_saml_response(raw: str) -> str:
    return base64.b64decode(raw).decode("utf-8")


def parse_response(
    saml_response_xml: str,
    provider: dict[str, Any],
    expected_destination: str,
) -> dict[str, Any]:
    """Verify the SAMLResponse signature and extract the user identity.

    Returns {name_id, email, first_name, last_name, attributes}.
    """
    # XMLDSig verification (signxml) — also enforces well-formed XML safely.
    # Pass bytes: lxml rejects str input that carries an XML declaration
    # (real IdPs like Okta emit `<?xml version="1.0" encoding="UTF-8"?>`).
    verified = XMLVerifier().verify(
        saml_response_xml.encode("utf-8")
        if isinstance(saml_response_xml, str)
        else saml_response_xml,
        x509_cert=provider["idp_cert"],
    )
    signed = cast(Any, verified)
    tree = signed.signed_xml  # already a parsed Element (signxml >= 5)

    assertion = tree.find(f".//{{{SAML_NS}}}Assertion")
    if assertion is None:
        raise ValueError("no SAML assertion in response")

    # Destination check on the response (best-effort; some IdPs omit it).
    response_node = tree
    if response_node.tag != f"{{{PROTOCOL_NS}}}Response":
        response_node = tree.find(f".//{{{PROTOCOL_NS}}}Response")
    if response_node is not None:
        dest = response_node.get("Destination")
        if dest and dest != expected_destination:
            raise ValueError("SAML response Destination mismatch")

    status = tree.find(f".//{{{PROTOCOL_NS}}}Status/{{{PROTOCOL_NS}}}StatusCode")
    if status is not None:
        value = status.get("Value", "")
        if not value.endswith("Success"):
            raise ValueError(f"SAML status not Success: {value}")

    name_id_el = assertion.find(f".//{{{SAML_NS}}}NameID")
    name_id = name_id_el.text if name_id_el is not None else None
    if not name_id:
        raise ValueError("no NameID in assertion")

    email = name_id
    attributes: dict[str, Any] = {}
    for attr in assertion.findall(f".//{{{SAML_NS}}}Attribute"):
        name = attr.get("Name")
        values = [
            v.text
            for v in attr.findall(f"{{{SAML_NS}}}AttributeValue")
            if v.text
        ]
        if name:
            attributes[name] = values[0] if len(values) == 1 else values
    if "email" in attributes:
        email = attributes["email"]
    elif "mail" in attributes:
        email = attributes["mail"]

    return {
        "name_id": name_id,
        "email": (email or "").strip().lower(),
        "first_name": attributes.get("firstName") or attributes.get("givenName"),
        "last_name": attributes.get("lastName") or attributes.get("sn"),
        "attributes": attributes,
    }
