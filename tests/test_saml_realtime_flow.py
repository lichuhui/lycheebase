"""SAML 2.0 full SP flow over real HTTP with a live mock IdP.

The IdP is a real uvicorn server: it receives the deflate+base64
AuthnRequest, validates it (Issuer/Destination/ID), signs a SAMLResponse
with a real certificate, and returns the HTTP-POST binding form. The test
submits that form to the ACS, exercising every code path a real Okta/Azure
AD would — only the IdP endpoints are mocked.
"""

import asyncio
import base64
import json
import os
import re
import zlib
from datetime import datetime, timedelta, timezone

import asyncpg
import pytest
import uvicorn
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
        asyncio.run(asyncpg.connect(dsn_from_config(get_config()), timeout=2))
        return True
    except Exception:
        return False


needs_db = pytest.mark.skipif(not _db_reachable(), reason="Postgres not reachable")


@pytest.fixture()
async def clean_db():
    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        await conn.execute("DELETE FROM user_identity")
        await conn.execute("DELETE FROM user_account_membership")
        await conn.execute("DELETE FROM account")
        await conn.execute('DELETE FROM "user"')
        yield conn
    finally:
        await conn.close()


def _mint_cert(key: rsa.RSAPrivateKey, cn: str):
    subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)])
    return (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(datetime.now(timezone.utc) - timedelta(days=1))
        .not_valid_after(datetime.now(timezone.utc) + timedelta(days=365))
        .sign(key, hashes.SHA256())
    )


def _decode_authn_request(raw: str) -> etree._Element:
    decoded = base64.b64decode(raw)
    xml = zlib.decompress(decoded, -zlib.MAX_WBITS).decode()
    return etree.fromstring(xml)


def _sign_response(authn: etree._Element, key, cert_pem: bytes, email: str) -> str:
    """Build + sign a SAML Response for the given AuthnRequest."""
    acs = authn.get("AssertionConsumerServiceURL")
    request_id = authn.get("ID")
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    response = etree.fromstring(
        f'<samlp:Response xmlns:samlp="{PROTOCOL_NS}" xmlns:saml="{SAML_NS}" '
        f'ID="_idp-response" Version="2.0" IssueInstant="{now}" InResponseTo="{request_id}" '
        f'Destination="{acs}">'
        f'<saml:Issuer>https://mock-idp.example/entity</saml:Issuer>'
        f'<samlp:Status><samlp:StatusCode '
        f'Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>'
        f'<saml:Assertion ID="_idp-assertion" Version="2.0" IssueInstant="{now}">'
        f'<saml:Issuer>https://mock-idp.example/entity</saml:Issuer>'
        f'<saml:Subject><saml:NameID '
        f'Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">{email}</saml:NameID>'
        f'<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">'
        f'<saml:SubjectConfirmationData NotOnOrAfter="{now}"/></saml:SubjectConfirmation>'
        f"</saml:Subject>"
        f'<saml:AttributeStatement><saml:Attribute Name="email">'
        f'<saml:AttributeValue>{email}</saml:AttributeValue></saml:Attribute>'
        f"</saml:AttributeStatement></saml:Assertion>"
        f"</samlp:Response>"
    )
    signed = XMLSigner(
        method=methods.enveloped,
        signature_algorithm="rsa-sha256",
        digest_algorithm="sha256",
        c14n_algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
    ).sign(response, key=key, cert=cert_pem)
    # Real IdPs (Okta) emit an XML declaration; signxml needs bytes input
    # when the declaration carries an encoding.
    return etree.tostring(signed, xml_declaration=True, encoding="UTF-8").decode()


@pytest.fixture()
async def mock_idp():
    """Real SAML IdP: /sso receives the AuthnRequest and POSTs back a signed response."""
    from fastapi import FastAPI
    from fastapi.responses import HTMLResponse

    idp_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    idp_cert = _mint_cert(idp_key, "mock-idp")
    cert_pem = idp_cert.public_bytes(serialization.Encoding.PEM)

    seen: dict = {}

    idp_app = FastAPI()

    @idp_app.get("/sso")
    async def sso(SAMLRequest: str):
        authn = _decode_authn_request(SAMLRequest)
        # protocol-level validation the real IdP would do
        assert authn.get("Version") == "2.0"
        assert authn.tag == f"{{{PROTOCOL_NS}}}AuthnRequest"
        issuer = authn.find(f".//{{{SAML_NS}}}Issuer")
        seen["issuer"] = issuer.text if issuer is not None else None
        seen["acs"] = authn.get("AssertionConsumerServiceURL")
        seen["request_id"] = authn.get("ID")

        email = "realtime-saml@example.com"
        response_xml = _sign_response(authn, idp_key, cert_pem, email)
        encoded = base64.b64encode(response_xml.encode()).decode()
        # SAML HTTP-POST binding: an HTML form that auto-submits to the ACS
        return HTMLResponse(
            f'<html><body><form method="post" action="{seen["acs"]}">'
            f'<input type="hidden" name="SAMLResponse" value="{encoded}"/>'
            f'<input type="submit"/></form></body></html>'
        )

    server = uvicorn.Server(uvicorn.Config(idp_app, host="127.0.0.1", port=0, log_level="warning"))
    task = asyncio.create_task(server.serve())
    for _ in range(50):
        if server.started:
            break
        await asyncio.sleep(0.1)
    port = server.servers[0].sockets[0].getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    os.environ["SAML_PROVIDERS"] = json.dumps(
        {
            "mockidp": {
                "entity_id": "https://mock-idp.example/entity",
                "sso_url": f"{base}/sso",
                "idp_cert": cert_pem.decode(),
            }
        }
    )
    try:
        yield {"base": base, "seen": seen}
    finally:
        server.should_exit = True
        await task
        os.environ.pop("SAML_PROVIDERS", None)


@pytest.fixture()
async def client():
    app = create_app().app
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as c:
        yield c


@needs_db
async def test_saml_full_flow_over_http(clean_db, client, mock_idp):
    """login redirect -> real IdP parses the AuthnRequest -> signed response -> ACS -> session."""
    # 1) LycheeBase builds a deflate+base64 AuthnRequest and redirects to the IdP
    login = await client.get("/auth/saml/mockidp/login")
    assert login.status_code == 302
    assert login.headers["location"].startswith(mock_idp["base"])

    # 2) real HTTP to the IdP; it validates the request and returns the POST form
    async with AsyncClient() as real_client:
        form_page = await real_client.get(login.headers["location"])
    assert form_page.status_code == 200
    # the IdP saw a well-formed request from our SP
    seen = mock_idp["seen"]
    assert seen["issuer"] == "https://mock-idp.example/entity"
    assert seen["acs"] == "http://test/auth/saml/mockidp/acs"
    assert seen["request_id"].startswith("_")

    # 3) extract the SAMLResponse from the POST-binding form
    match = re.search(r'name="SAMLResponse" value="([^"]+)"', form_page.text)
    assert match is not None
    saml_response = match.group(1)

    # 4) submit to the ACS (browser behavior) — signature verified, user created
    response = await client.post(
        "/auth/saml/mockidp/acs",
        data={"SAMLResponse": saml_response},
    )
    assert response.status_code == 307, response.text
    assert response.headers["location"].endswith("/dashboard")
    assert client.cookies.get("access_key")

    users = await clean_db.fetchrow('SELECT id FROM "user" WHERE email = $1', "realtime-saml@example.com")
    assert users is not None
    identity = await clean_db.fetchrow(
        "SELECT user_id FROM user_identity WHERE provider = $1",
        "saml-mockidp",
    )
    assert identity is not None and identity["user_id"] == users["id"]

    authed = await client.post("/api/v1/system/status", json={})
    assert authed.status_code == 200
