import hashlib

import pytest

from assistant_voice.checksums import digest_file, published_checksum_matches


def test_digest_matches_git_blob_sha1_and_sha256(tmp_path):
    path = tmp_path / "model.bin"
    path.write_bytes(b"hello\n")
    digests = digest_file(path)
    assert digests.git_blob_sha1 == "ce013625030ba8dba906f756967f9e9ca394464a"
    assert digests.sha256 == hashlib.sha256(b"hello\n").hexdigest()
    assert published_checksum_matches(
        f"sha1:{hashlib.sha1(b'hello\n', usedforsecurity=False).hexdigest()}", digests
    )
    assert not published_checksum_matches("sha256:" + "0" * 64, digests)


def test_unknown_checksum_kind_is_an_error(tmp_path):
    path = tmp_path / "model.bin"
    path.write_bytes(b"x")
    with pytest.raises(ValueError, match="unknown checksum kind: md5"):
        published_checksum_matches("md5:abc", digest_file(path))
