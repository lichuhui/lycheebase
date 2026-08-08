"""IdP metadata parsing (Okta/Azure AD interop) — unit tests."""

import base64
from datetime import datetime, timedelta, timezone

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

from lycheebase.services.saml_metadata import (
    build_provider_config,
    parse_idp_metadata,
)


def _make_cert() -> bytes:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "okta-idp")])
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(datetime.now(timezone.utc) - timedelta(days=1))
        .not_valid_after(datetime.now(timezone.utc) + timedelta(days=365))
        .sign(key, hashes.SHA256())
    )
    return cert.public_bytes(serialization.Encoding.DER)


def _metadata_xml(cert_der: bytes) -> str:
    cert_b64 = base64.b64encode(cert_der).decode()
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata"
  entityID="http://www.okta.com/exk1ab2cdef3ghiJKL4x5">
  <md:IDPSSODescriptor WantAuthnRequestsSigned="false"
    protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:KeyDescriptor use="signing">
      <ds:KeyInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
        <ds:X509Data><ds:X509Certificate>{cert_b64}</ds:X509Certificate></ds:X509Data>
      </ds:KeyInfo>
    </md:KeyDescriptor>
    <md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat>
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST"
      Location="https://dev-1234.okta.com/app/lycheebase/exk1ab2cdef3ghiJKL4x5/sso/saml"/>
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect"
      Location="https://dev-1234.okta.com/app/lycheebase/exk1ab2cdef3ghiJKL4x5/sso/saml"/>
  </md:IDPSSODescriptor>
</md:EntityDescriptor>'''


def test_parse_idp_metadata():
    cert_der = _make_cert()
    parsed = parse_idp_metadata(_metadata_xml(cert_der))

    assert parsed["entity_id"] == "http://www.okta.com/exk1ab2cdef3ghiJKL4x5"
    # picks the HTTP-Redirect binding
    assert parsed["sso_url"].endswith("/sso/saml")
    assert "HTTP-Redirect" not in parsed  # not a binding artifact
    # certificate is valid PEM
    assert parsed["idp_cert"].startswith("-----BEGIN CERTIFICATE-----")
    assert parsed["idp_cert"].rstrip().endswith("-----END CERTIFICATE-----")
    # round-trips to the same DER
    der_b64 = "".join(
        line for line in parsed["idp_cert"].splitlines() if "CERTIFICATE" not in line
    )
    assert base64.b64decode(der_b64) == cert_der


def test_build_provider_config_overrides_sp_entity_id():
    parsed = build_provider_config(_metadata_xml(_make_cert()), sp_entity_id="http://localhost:5006/auth/saml/okta")
    assert parsed["entity_id"] == "http://localhost:5006/auth/saml/okta"
    assert parsed["sso_url"].endswith("/sso/saml")
    assert "idp_cert" in parsed


def test_parse_rejects_metadata_without_redirect_binding():
    xml = _metadata_xml(_make_cert()).replace("HTTP-Redirect", "HTTP-POST")
    with pytest.raises(ValueError, match="HTTP-Redirect"):
        parse_idp_metadata(xml)
