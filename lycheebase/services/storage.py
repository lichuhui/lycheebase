"""Object storage abstraction (PRD M8: provider selection).

``STORAGE_PROVIDER`` env selects the backend (default ``db`` — the current
Postgres bytea column):

- ``db``: binary lives in the ``file.data`` bytea column (no extra services).
- ``local``: binary on the host filesystem under ``LOCAL_STORAGE_DIR``
  (default ``uploads/``), keyed ``{account_id}/{file_id}`` (ULID filename);
  the DB row keeps metadata with a NULL data column.
- ``s3``: binary in an S3-compatible bucket (``S3_BUCKET`` env, optional
  ``S3_ENDPOINT_URL`` for MinIO etc.), keyed ``{account_id}/{file_id}``.
  Requires ``boto3`` (lazily imported so db/local need no extra deps).

ponytail: per-provider functions are sync filesystem/SDK calls; a background
uploader with server-side hashing is the upgrade path if throughput matters.
"""

import os
from pathlib import Path
from typing import Any



def provider() -> str:
    return os.environ.get("STORAGE_PROVIDER", "db")


def stores_in_db() -> bool:
    """True when the binary payload belongs in the ``file.data`` column."""
    return provider() == "db"


def _local_path(account_id: str, file_id: str) -> Path:
    # Read env per call: the module may outlive a test/process env change.
    return Path(os.environ.get("LOCAL_STORAGE_DIR", "uploads")) / account_id / file_id


def save(account_id: str, file_id: str, data: bytes) -> None:
    """Persist binary outside Postgres (no-op for the db provider)."""
    backend = provider()
    if backend == "local":
        path = _local_path(account_id, file_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    elif backend == "s3":
        client = _s3_client()
        client.put_object(
            Bucket=os.environ["S3_BUCKET"],
            Key=f"{account_id}/{file_id}",
            Body=data,
        )


def load(account_id: str, file_id: str) -> bytes | None:
    """Read binary from the backend (None for db provider / missing key)."""
    backend = provider()
    if backend == "local":
        path = _local_path(account_id, file_id)
        return path.read_bytes() if path.exists() else None
    if backend == "s3":
        client = _s3_client()
        try:
            response = client.get_object(
                Bucket=os.environ["S3_BUCKET"],
                Key=f"{account_id}/{file_id}",
            )
            return response["Body"].read()
        except Exception:
            return None
    return None


def delete(account_id: str, file_id: str) -> None:
    """Remove binary from the backend (no-op for db provider)."""
    backend = provider()
    if backend == "local":
        path = _local_path(account_id, file_id)
        if path.exists():
            path.unlink()
    elif backend == "s3":
        client = _s3_client()
        try:
            client.delete_object(
                Bucket=os.environ["S3_BUCKET"],
                Key=f"{account_id}/{file_id}",
            )
        except Exception:
            pass


def _s3_client() -> Any:
    try:
        import boto3
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError("STORAGE_PROVIDER=s3 requires boto3 (uv add boto3)") from exc
    return boto3.client(
        "s3",
        endpoint_url=os.environ.get("S3_ENDPOINT_URL"),
        aws_access_key_id=os.environ.get(
            "S3_ACCESS_KEY_ID", os.environ.get("AWS_ACCESS_KEY_ID")
        ),
        aws_secret_access_key=os.environ.get(
            "S3_SECRET_ACCESS_KEY", os.environ.get("AWS_SECRET_ACCESS_KEY")
        ),
    )
