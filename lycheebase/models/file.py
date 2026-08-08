"""File storage model (PRD §4.2 / M6 文件存储)."""

from datetime import datetime

from lycheebase.models.base import (
    UlidMixin,
    timestamp_field,
    ulid_field,
)

FILE_TABLE = "file"


class FileModel(UlidMixin):
    """Stored file metadata; binary lives per STORAGE_PROVIDER (db bytea / local disk / S3)."""

    table_name = FILE_TABLE

    account_id: str = ulid_field("account_id")
    name: str
    mime_type: str | None = None
    size: int = 0
    data: bytes | None = None  # NULL when a non-db provider stores the binary
    created_by: str = ulid_field("created_by")
    created_at: datetime = timestamp_field()
