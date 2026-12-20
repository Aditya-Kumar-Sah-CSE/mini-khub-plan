from pathlib import Path
import re
import uuid
import httpx
from fastapi import HTTPException, UploadFile, status

from app.core.config import settings

MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB per screenshot
_ALLOWED_EXT_MIME = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}
_SAFE_FILENAME_RE = re.compile(r"^[a-f0-9]{32}\.(png|jpg|jpeg|webp)$")


def _matches_magic_bytes(data: bytes, ext: str) -> bool:
    if ext == ".png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in (".jpg", ".jpeg"):
        return data.startswith(b"\xff\xd8\xff")
    if ext == ".webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return False


def _validate_image(upload: UploadFile, data: bytes) -> tuple[str, str]:
    orig_name = (upload.filename or "").strip()
    ext = Path(orig_name).suffix.lower()
    if ext not in _ALLOWED_EXT_MIME:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported image format. Allowed: PNG, JPG, JPEG, WEBP.",
        )
    if len(data) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Image file '{orig_name}' is empty.",
        )
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Image file '{orig_name}' exceeds the 5 MB limit.",
        )
    if not _matches_magic_bytes(data, ext):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File '{orig_name}' does not match its declared image format.",
        )
    return ext, _ALLOWED_EXT_MIME[ext]


def _supabase_storage_configured() -> bool:
    return bool(settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY)


async def store_idea_image(
    project_id: int, upload: UploadFile
) -> tuple[str, str, str, str, int]:
    """Validate and persist an image without storing binaries in the database.

    Returns (storage_provider, storage_key, image_url, mime_type, file_size).
    """
    data = await upload.read()
    ext, mime_type = _validate_image(upload, data)
    filename = f"{uuid.uuid4().hex}{ext}"
    storage_key = f"ideas/{project_id}/{filename}"

    if _supabase_storage_configured():
        base_url = settings.SUPABASE_URL.rstrip("/")  # type: ignore[union-attr]
        bucket = settings.SUPABASE_STORAGE_BUCKET
        upload_url = f"{base_url}/storage/v1/object/{bucket}/{storage_key}"
        headers = {
            "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
            "apikey": str(settings.SUPABASE_SERVICE_ROLE_KEY),
            "Content-Type": mime_type,
            "x-upsert": "true",
        }
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(upload_url, headers=headers, content=data)
            if resp.status_code not in (200, 201):
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="Failed to store image in configured cloud storage.",
                )
        public_url = f"{base_url}/storage/v1/object/public/{bucket}/{storage_key}"
        return "supabase", storage_key, public_url, mime_type, len(data)

    target_dir = Path(settings.UPLOAD_DIR).resolve() / "ideas" / str(project_id)
    target_dir.mkdir(parents=True, exist_ok=True)
    target_file = target_dir / filename
    target_file.write_bytes(data)
    image_url = f"/api/v1/uploads/ideas/{project_id}/{filename}"
    return "local", storage_key, image_url, mime_type, len(data)


def resolve_local_idea_image(project_id: int, filename: str) -> Path:
    if not _SAFE_FILENAME_RE.match(filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found")
    base_dir = (Path(settings.UPLOAD_DIR).resolve() / "ideas" / str(project_id)).resolve()
    file_path = (base_dir / filename).resolve()
    if base_dir not in file_path.parents or not file_path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found")
    return file_path


def delete_stored_idea_image(storage_provider: str, storage_key: str) -> None:
    if storage_provider == "supabase" and _supabase_storage_configured():
        base_url = settings.SUPABASE_URL.rstrip("/")  # type: ignore[union-attr]
        bucket = settings.SUPABASE_STORAGE_BUCKET
        del_url = f"{base_url}/storage/v1/object/{bucket}/{storage_key}"
        headers = {
            "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
            "apikey": str(settings.SUPABASE_SERVICE_ROLE_KEY),
        }
        try:
            with httpx.Client(timeout=10.0) as client:
                client.delete(del_url, headers=headers)
        except httpx.HTTPError:
            pass
        return

    if storage_provider == "local":
        base_root = Path(settings.UPLOAD_DIR).resolve()
        candidate = (base_root / storage_key).resolve()
        if base_root in candidate.parents and candidate.is_file():
            try:
                candidate.unlink()
            except OSError:
                pass

