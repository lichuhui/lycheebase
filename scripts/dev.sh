#!/usr/bin/env bash
# LycheeBase dev server — frontend hot-rebuild (Mountaineer watch).
#
#   TSX/TS/JS 改动 → 自动重编译(~0.6s) → 浏览器手动刷新(F5) 看效果
#   CSS 改动    → 改完执行: rm -f lycheebase/views/_static/app_globals.css && touch lycheebase/views/app/layout.tsx
#   Python 改动 → 自动重启
#
# 验证 OK 后仍需 production build + 容器 build:
#   podman build --network host -t lycheebase_app .
set -euo pipefail
cd "$(dirname "$0")/.."
export UV_DEFAULT_INDEX=https://pypi.org/simple UV_PIP_DEFAULT_INDEX_URL=https://pypi.org/simple
# 连容器 postgres（宿主映射 5433），与生产同一数据源
export POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=5433 POSTGRES_USER=lycheebase POSTGRES_PASSWORD=lycheebase POSTGRES_DB=lycheebase
# 与生产一致的 SSO 配置（GitHub OAuth / Okta SAML）
export OAUTH_PROVIDERS='{"github":{"client_id":"Ov23liz9EsMT1w7THYpo","client_secret":"40bf67a71e0f5307d1800cb8702e26aa8b8d6c14"}}'
export SAML_PROVIDERS='{"okta":{"entity_id":"http://localhost:5006/auth/saml/okta","sso_url":"https://trial-4561727.okta.com/app/trial-4561727_lycheebase_1/exk165thfr8GxmW4l698/sso/saml","idp_cert":"-----BEGIN CERTIFICATE-----\nMIIDqjCCApKgAwIBAgIGAZ/g7s1pMA0GCSqGSIb3DQEBCwUAMIGVMQswCQYDVQQG\nEwJVUzETMBEGA1UECAwKQ2FsaWZvcm5pYTEWMBQGA1UEBwwNU2FuIEZyYW5jaXNj\nbzENMAsGA1UECgwET2t0YTEUMBIGA1UECwwLU1NPUHJvdmlkZXIxFjAUBgNVBAMM\nDXRyaWFsLTQ1NjE3MjcxHDAaBgkqhkiG9w0BCQEWDWluZm9Ab2t0YS5jb20wHhcN\nMjYwODA4MTAzMTU0WhcNMzYwODA4MTAzMjU0WjCBlTELMAkGA1UEBhMCVVMxEzAR\nBgNVBAgMCkNhbGlmb3JuaWExFjAUBgNVBAcMDVNhbiBGcmFuY2lzY28xDTALBgNV\nBAoMBE9rdGExFDASBgNVBAsMC1NTT1Byb3ZpZGVyMRYwFAYDVQQDDA10cmlhbC00\nNTYxNzI3MRwwGgYJKoZIhvcNAQkBFg1pbmZvQG9rdGEuY29tMIIBIjANBgkqhkiG\n9w0BAQEFAAOCAQ8AMIIBCgKCAQEAt+FBk5Gc8pxUWKd1YI1Cy1W04pfzBSNzvPZl\nCXpaJx89udsPymDBs84KeZTXBcKX5vek6h+izR0nZ0qyjKl5tGMQVU/5d5BUpLzF\nr3orZ6pN4oeaJGPjRoZmQlfB5bjQKH/J9GCBE8J2HRPZB2uFqF23DgsNsAO0R+Da\naXVQpbEDxRH60sXXmqD0AqckGzmuU/QH7xv2crmuMTd72FMCA+WUVY036JzHQhoF\nunTAEwqIZn26DTYnanbBLL6N31CCQAHukv3yESxWfnMQBqBBKTpWUT/stoV31I5y\nHSdcZ+u2yPhpCXlTkD802+6gJ7DTy4B3j8JfPYbqInqKHuwIHQIDAQABMA0GCSqG\nSIb3DQEBCwUAA4IBAQCEW4ni5al80kQ+DilRI8UZh7qviLLTp+hrusNvirLoh5c0\n9nZmiCmj1YqUnbmtmDutiUhmCXW393xY1myzkgCDPQ5du92kMR6iSbxERs5Koxrl\ndUHgvcbmRHLuWLEzm7sgrpdtU6yR8qzSXlF9Hg0SUZWAd3EJ3OuQRVZLah3YqtUk\nZo9kjDEPZowt+Dq7iNqCdrKu/2jnbTX64xsAOU03TQTVI+6jDzDwYZkseu2t3SWD\nOYC2y5HyTUldEkywnXq6HP74hgBqZg4U605THYn+dK6sAJV0jRhFKy5tYgqVKQu5\nDpN/b1Af/0KTDVSV/HZsEPO0gU1pl/tqWF6bUgf+\n-----END CERTIFICATE-----\n"}}'
# waymark bridge 常驻（boot-singleton 5s 超时探活失败率高；预先拉起更稳）
if ! ss -ltn 2>/dev/null | grep -q ':24117 '; then
  export WAYMARK_DATABASE_URL="postgres://$POSTGRES_USER:$POSTGRES_PASSWORD@$POSTGRES_HOST:$POSTGRES_PORT/$POSTGRES_DB"
  nohup .venv/lib/python3.14/site-packages/waymark/bin/waymark-bridge > /tmp/waymark-bridge.log 2>&1 &
fi

exec uv run python -c "
from mountaineer.cli import handle_runserver
handle_runserver(
    package='lycheebase',
    webservice='lycheebase.main:app',
    webcontroller='lycheebase.main:controller',
    host='127.0.0.1',
    port=5013,
)
"
