import os
import re
from io import BytesIO
from django.conf import settings
from PIL import Image, UnidentifiedImageError
import cloudinary
import cloudinary.uploader


MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP", "GIF"}
SAFE_FOLDER_RE = re.compile(r"^[a-zA-Z0-9/_-]+$")


class CloudinaryConfigError(Exception):
    pass


class ImageValidationError(Exception):
    pass


def _configure_cloudinary() -> None:
    cloudinary_url = getattr(settings, "CLOUDINARY_URL", "") or os.getenv("CLOUDINARY_URL", "")
    cloud_name = getattr(settings, "CLOUDINARY_CLOUD_NAME", "") or os.getenv("CLOUDINARY_CLOUD_NAME", "")
    api_key = getattr(settings, "CLOUDINARY_API_KEY", "") or os.getenv("CLOUDINARY_API_KEY", "")
    api_secret = getattr(settings, "CLOUDINARY_API_SECRET", "") or os.getenv("CLOUDINARY_API_SECRET", "")

    if cloudinary_url:
        cloudinary.config(cloudinary_url=cloudinary_url, secure=True)
        return

    if cloud_name and api_key and api_secret:
        cloudinary.config(
            cloud_name=cloud_name,
            api_key=api_key,
            api_secret=api_secret,
            secure=True,
        )
        return

    raise CloudinaryConfigError(
        "Cloudinary is not configured. Set CLOUDINARY_URL or CLOUDINARY_CLOUD_NAME, "
        "CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in .env."
    )


def validate_image_upload(uploaded_file) -> bytes:
    if not uploaded_file:
        raise ImageValidationError("Image file is required.")

    file_size = getattr(uploaded_file, "size", None)
    if file_size is not None and file_size > MAX_IMAGE_BYTES:
        raise ImageValidationError(f"Image file exceeds the {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit.")

    if hasattr(uploaded_file, "seek"):
        uploaded_file.seek(0)
    raw_bytes = uploaded_file.read()
    if hasattr(uploaded_file, "seek"):
        uploaded_file.seek(0)

    if not raw_bytes:
        raise ImageValidationError("Uploaded file is empty.")
    if len(raw_bytes) > MAX_IMAGE_BYTES:
        raise ImageValidationError(f"Image file exceeds the {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit.")

    try:
        with Image.open(BytesIO(raw_bytes)) as img:
            img.verify()
            img_format = (img.format or "").upper()
    except (UnidentifiedImageError, OSError, ValueError):
        raise ImageValidationError("Uploaded file is not a valid image.")

    if img_format not in ALLOWED_IMAGE_FORMATS:
        raise ImageValidationError(
            f"Unsupported image format '{img_format}'. Allowed: JPEG, PNG, WEBP, GIF."
        )

    return raw_bytes


def upload_image_to_cloudinary(uploaded_file, folder: str = "sass/uploads", public_id: str | None = None) -> dict:
    clean_folder = (folder or "sass/uploads").strip("/")
    if not SAFE_FOLDER_RE.match(clean_folder):
        raise ImageValidationError("Invalid Cloudinary folder name.")

    raw_bytes = validate_image_upload(uploaded_file)
    _configure_cloudinary()

    options = {
        "folder": clean_folder,
        "resource_type": "image",
        "overwrite": True,
        "unique_filename": True,
    }
    if public_id:
        options["public_id"] = public_id

    result = cloudinary.uploader.upload(BytesIO(raw_bytes), **options)
    return {
        "url": result.get("secure_url") or result.get("url"),
        "secure_url": result.get("secure_url") or result.get("url"),
        "public_id": result.get("public_id"),
        "width": result.get("width"),
        "height": result.get("height"),
        "format": result.get("format"),
        "bytes": result.get("bytes"),
    }
