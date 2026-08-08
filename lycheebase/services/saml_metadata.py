"""IdP metadata parsing (SAML real-provider interop).

Most IdPs (Okta, Azure AD) publish a metadata XML containing the SSO
endpoint, the signing certificate (base64 DER), and the entity ID. This
turns that XML into the ``SAML_PROVIDERS`` config entry — the certificate
is converted from base64 DER to PEM for signxml.
"""

import base64
import json
from typing import Any

import defusedxml.ElementTree as ET

MD_NS = "urn:oasis:names:tc:SAML:2.0:metadata"
DS_NS = "http://www.w3.org/2000/09/xmldsig#"


def _pem_from_der(der_b64: str) -> str:
    """base64 DER certificate -> PEM block."""
    der = base64.b64decode("".join(der_b64.split()))
    b64 = base64.b64encode(der).decode()
    lines = [b64[i : i + 64] for i in range(0, len(b64), 64)]
    return "-----BEGIN CERTIFICATE-----\n" + "\n".join(lines) + "\n-----END CERTIFICATE-----\n"


def parse_idp_metadata(xml_text: str) -> dict[str, Any]:
    """Extract {entity_id, sso_url, idp_cert} from a SAML 2.0 metadata doc.

    Picks the HTTP-Redirect SingleSignOnService and the first signing
    certificate (KeyDescriptor use="signing", else any).
    """
    root = ET.fromstring(xml_text)
    entity_id = root.get("entityID")
    if not entity_id:
        raise ValueError("metadata has no entityID")

    sso_url = None
    for sso in root.iter(f"{{{MD_NS}}}SingleSignOnService"):
        if sso.get("Binding", "").endswith("HTTP-Redirect") and sso.get("Location"):
            sso_url = sso.get("Location")
            break
    if not sso_url:
        raise ValueError("metadata has no HTTP-Redirect SingleSignOnService")

    cert_der = None
    certs: list[str] = []
    for key in root.iter(f"{{{MD_NS}}}KeyDescriptor"):
        cert_node = key.find(f".//{{{DS_NS}}}X509Certificate")
        if cert_node is not None and cert_node.text:
            certs.append(cert_node.text.strip())
    if not certs:
        raise ValueError("metadata has no X509Certificate")

    signing = [
        c
        for c, key in zip(certs, root.iter(f"{{{MD_NS}}}KeyDescriptor"))
        if key.get("use") == "signing"
    ]
    cert_der = (signing or certs)[0]

    return {
        "entity_id": entity_id,
        "sso_url": sso_url,
        "idp_cert": _pem_from_der(cert_der),
    }


def build_provider_config(
    metadata_xml: str,
    sp_entity_id: str | None = None,
    nameid_format: str | None = None,
) -> dict[str, Any]:
    """Full SAML_PROVIDERS entry for one IdP.

    ``sp_entity_id`` overrides the AuthnRequest Issuer (the SP's own entity
    ID — what you configured as the Okta Audience URI). Defaults to the IdP
    entity ID.
    """
    parsed = parse_idp_metadata(metadata_xml)
    config = {
        "entity_id": sp_entity_id or parsed["entity_id"],
        "sso_url": parsed["sso_url"],
        "idp_cert": parsed["idp_cert"],
    }
    if nameid_format:
        config["nameid_format"] = nameid_format
    return config


def provider_config_json(metadata_xml: str, sp_entity_id: str | None = None) -> str:
    """CLI helper output: JSON to paste into SAML_PROVIDERS."""
    return json.dumps(build_provider_config(metadata_xml, sp_entity_id), indent=2)
