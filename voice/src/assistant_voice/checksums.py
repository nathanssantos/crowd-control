import hashlib
from dataclasses import dataclass
from pathlib import Path

READ_CHUNK_BYTES = 1024 * 1024


@dataclass(frozen=True)
class FileDigests:
    size_bytes: int
    sha256: str
    sha1: str
    git_blob_sha1: str


def digest_file(path: Path) -> FileDigests:
    size_bytes = path.stat().st_size
    sha256 = hashlib.sha256()
    sha1 = hashlib.sha1(usedforsecurity=False)
    git_blob = hashlib.sha1(usedforsecurity=False)
    git_blob.update(f"blob {size_bytes}\0".encode())
    with path.open("rb") as handle:
        while chunk := handle.read(READ_CHUNK_BYTES):
            sha256.update(chunk)
            sha1.update(chunk)
            git_blob.update(chunk)
    return FileDigests(size_bytes, sha256.hexdigest(), sha1.hexdigest(), git_blob.hexdigest())


def published_checksum_matches(published_checksum: str, digests: FileDigests) -> bool:
    kind, _, expected = published_checksum.partition(":")
    actual = {
        "sha256": digests.sha256,
        "sha1": digests.sha1,
        "git-blob-sha1": digests.git_blob_sha1,
    }.get(kind)
    if actual is None:
        raise ValueError(f"unknown checksum kind: {kind}")
    return actual == expected
