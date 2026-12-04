import codecs
import uuid
from pathlib import Path

import aiofiles
from fastapi import HTTPException, UploadFile

from app.core.config import settings


FORMATS = {
    ".pdf": ("application/pdf", b"%PDF-"),
    ".png": ("image/png", b"\x89PNG\r\n\x1a\n"),
    ".jpg": ("image/jpeg", b"\xff\xd8\xff"),
    ".jpeg": ("image/jpeg", b"\xff\xd8\xff"),
    ".txt": ("text/plain", b""),
    ".csv": ("text/csv", b""),
}


class StorageService:
    def __init__(self, upload_dir: str = settings.STORAGE_PATH):
        if settings.is_serverless_runtime and upload_dir == "./storage/uploads":
            self.upload_dir = "/tmp/docuflow_uploads"
        else:
            self.upload_dir = upload_dir

    async def save_upload(self, file: UploadFile, org_id: str) -> dict:
        filename = Path((file.filename or "").replace("\\", "/")).name
        suffix = Path(filename).suffix.lower()
        if not filename or len(filename) > 255 or suffix not in FORMATS:
            raise HTTPException(400, "Upload a PDF, PNG, JPEG, CSV or UTF-8 TXT file with a valid filename.")
        mime, signature = FORMATS[suffix]
        claimed = (file.content_type or "").split(";")[0].lower()
        if claimed == "image/pjpeg":
            claimed = "image/jpeg"
        if suffix == ".csv" and claimed in ("application/vnd.ms-excel", "text/plain"):
            claimed = "text/csv"
        if claimed not in ("", mime, "application/octet-stream"):
            raise HTTPException(400, "The file extension and declared media type do not match.")
        header = await file.read(16)
        if not header or not header.startswith(signature):
            raise HTTPException(400, "The file signature does not match its extension.")
        await file.seek(0)
        root = Path(self.upload_dir)
        root.mkdir(parents=True, exist_ok=True)
        opaque_name = f"{uuid.uuid4().hex}{suffix}"
        path = root / opaque_name
        count = 0
        decoder = codecs.getincrementaldecoder("utf-8-sig")() if suffix in (".txt", ".csv") else None
        try:
            async with aiofiles.open(path, "xb") as output:
                while chunk := await file.read(64 * 1024):
                    count += len(chunk)
                    if count > settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024:
                        raise HTTPException(413, f"Uploads are limited to {settings.MAX_UPLOAD_SIZE_MB} MB.")
                    if decoder:
                        if b"\0" in chunk:
                            raise HTTPException(400, "Text uploads must contain UTF-8 text.")
                        decoder.decode(chunk)
                    await output.write(chunk)
                if decoder:
                    decoder.decode(b"", final=True)
        except UnicodeDecodeError as exc:
            path.unlink(missing_ok=True)
            raise HTTPException(400, "Text uploads must contain UTF-8 text.") from exc
        except BaseException:
            path.unlink(missing_ok=True)
            raise
        return {"opaque_filename": opaque_name, "original_name": filename, "mime_type": mime,
                "file_size": count, "storage_path": str(path)}


storage_service = StorageService()
