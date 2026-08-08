"""SAML 2.0 login flow with a locally-generated IdP (PRD M1).

A self-signed IdP certificate is minted with cryptography; a SAMLResponse
is built and XMLDSig-signed with signxml, then POSTed to the ACS. The flow
must verify the signature, provision the user, and issue the session cookie.
"""

import base64
import json
import os
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import asyncpg
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from httpx import ASGITransport, AsyncClient
from lxml import etree
from signxml import XMLSigner, methods

from lycheebase.app import create_app
from lycheebase.config import get_config
from lycheebase.services.db import dsn_from_config

pytestmark = pytest.mark.integration

SAML_NS = "urn:oasis:names:tc:SAML:2.0:assertion"
PROTOCOL_NS = "urn:oasis:names:tc:SAML:2.0:protocol"


def _db_reachable() -> bool:
    try:
        import asyncio

        asyncio.run(asyncpg.connect(dsn_from_config(get_config()), timeout=2))
        return True
    except Exception:
        return False


needs_db = pytest.mark.skipif(not _db_reachable(), reason="Postgres not reachable")


@pytest.fixture(scope="module")
def idp_keys():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "mock-idp")])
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
    return key, cert


@pytest.fixture()
def saml_providers(idp_keys):
    _, cert = idp_keys
    return {
        "mockidp": {
            "entity_id": "https://mock-idp.example/entity",
            "sso_url": "https://mock-idp.example/sso",
            "idp_cert": cert.public_bytes(serialization.Encoding.PEM).decode(),
        }
    }


@pytest.fixture(autouse=True)
def _saml_env(saml_providers):
    os.environ["SAML_PROVIDERS"] = json.dumps(saml_providers)
    yield
    os.environ.pop("SAML_PROVIDERS", None)


@pytest.fixture()
async def clean_db():
    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        await conn.execute("DELETE FROM user_identity")
        await conn.execute("DELETE FROM group_membership")
        await conn.execute("DELETE FROM user_account_membership")
        await conn.execute("DELETE FROM account")
        await conn.execute('DELETE FROM "user"')
        yield conn
    finally:
        await conn.close()


@pytest.fixture()
async def client():
    app = create_app().app
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as c:
        yield c


def _signed_response_xml(idp_key, idp_cert, email: str, acs_url: str) -> str:
    """Build + XMLDSig-sign a SAML Response containing a signed assertion."""
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    response = etree.fromstring(
        f'<samlp:Response xmlns:samlp="{PROTOCOL_NS}" xmlns:saml="{SAML_NS}" '
        f'ID="_mock-response" Version="2.0" IssueInstant="{now}" '
        f'Destination="{acs_url}">'
        f'<saml:Issuer>https://mock-idp.example/entity</saml:Issuer>'
        f'<samlp:Status><samlp:StatusCode '
        f'Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>'
        f'<saml:Assertion ID="_mock-assertion" Version="2.0" IssueInstant="{now}">'
        f'<saml:Issuer>https://mock-idp.example/entity</saml:Issuer>'
        f'<saml:Subject>'
        f'<saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">'
        f"{email}</saml:NameID>"
        f'<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">'
        f'<saml:SubjectConfirmationData NotOnOrAfter="{now}"/></saml:SubjectConfirmation>'
        f"</saml:Subject>"
        f'<saml:AttributeStatement>'
        f'<saml:Attribute Name="email"><saml:AttributeValue>{email}</saml:AttributeValue></saml:Attribute>'
        f"</saml:AttributeStatement>"
        f"</saml:Assertion>"
        f"</samlp:Response>"
    )
    cert_pem = idp_cert.public_bytes(serialization.Encoding.PEM)
    signed = XMLSigner(
        method=methods.enveloped,
        signature_algorithm="rsa-sha256",
        digest_algorithm="sha256",
        c14n_algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
    ).sign(response, key=idp_key, cert=cert_pem)
    return etree.tostring(signed).decode()


@needs_db
async def test_saml_login_redirects_to_idp(client, saml_providers):
    response = await client.get("/auth/saml/mockidp/login")
    assert response.status_code == 302
    location = urlparse(response.headers["location"])
    assert location.scheme == "https" and location.hostname == "mock-idp.example"
    params = parse_qs(location.query)
    assert "SAMLRequest" in params  # deflate+base64 AuthnRequest
    assert "saml_relay" in response.cookies


@needs_db
async def test_saml_acs_provisions_user_and_session(
    clean_db, client, idp_keys, saml_providers
):
    _, cert = idp_keys
    email = "saml-user@example.com"
    acs_url = "http://test/auth/saml/mockidp/acs"

    # login -> capture relay cookie + request id
    login = await client.get("/auth/saml/mockidp/login")
    assert login.status_code == 302

    saml_xml = _signed_response_xml(idp_key=idp_keys[0], idp_cert=cert, email=email, acs_url=acs_url)
    response = await client.post(
        "/auth/saml/mockidp/acs",
        json={
            "SAMLResponse": base64.b64encode(saml_xml.encode()).decode(),
            "RelayState": None,
        },
    )

    assert response.status_code == 307
    assert response.headers["location"].endswith("/dashboard")
    assert client.cookies.get("access_key")

    row = await clean_db.fetchrow(
        'SELECT id FROM "user" WHERE email = $1', email
    )
    assert row is not None
    identity = await clean_db.fetchrow(
        "SELECT user_id FROM user_identity WHERE provider = $1 AND provider_user_id = $2",
        "saml-mockidp",
        email,
    )
    assert identity is not None
    assert identity["user_id"] == row["id"]


@needs_db
async def test_saml_acs_rejects_tampered_signature(client, idp_keys):
    # A second (untrusted) key signs the response; verification must fail.
    evil_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "evil")])
    evil_cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(evil_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(datetime.now(timezone.utc) - timedelta(days=1))
        .not_valid_after(datetime.now(timezone.utc) + timedelta(days=365))
        .sign(evil_key, hashes.SHA256())
    )
    saml_xml = _signed_response_xml(
        idp_key=evil_key,
        idp_cert=evil_cert,
        email="evil@example.com",
        acs_url="http://test/auth/saml/mockidp/acs",
    )
    response = await client.post(
        "/auth/saml/mockidp/acs",
        json={"SAMLResponse": base64.b64encode(saml_xml.encode()).decode()},
    )
    assert response.status_code == 400


@needs_db
async def test_saml_unknown_provider_404(client):
    response = await client.get("/auth/saml/nosuch/login")
    assert response.status_code == 404
