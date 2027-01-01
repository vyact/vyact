"""On-demand previews for immutable local memo photos."""
from pathlib import Path
from tempfile import NamedTemporaryFile

from PIL import Image, ImageOps


def preview_path(source: Path) -> Path:
    return source.parent / ".previews" / (source.name.split("_", 1)[0] + ".jpg")


def memo_preview(source: Path) -> Path:
    target = preview_path(source)
    if target.is_file():
        return target
    try:
        with Image.open(source, formats=("JPEG", "PNG", "WEBP")) as image:
            if (image.width <= 1440 and image.height <= 1040) or getattr(image, "is_animated", False) or image.has_transparency_data:
                return source
            if image.width * image.height > Image.MAX_IMAGE_PIXELS:
                return source
            image.draft("RGB", (1440, 1040))
            image.thumbnail((1440, 1040))
            scaled = ImageOps.exif_transpose(image)
            target.parent.mkdir(exist_ok=True)
            with NamedTemporaryFile(dir=target.parent, delete=False) as output:
                temp = Path(output.name)
                try:
                    scaled.convert("RGB").save(output, "JPEG", quality=88)
                    output.close()
                    temp.replace(target)
                finally:
                    temp.unlink(missing_ok=True)
        return target
    except (OSError, ValueError, Image.DecompressionBombError):
        return source
