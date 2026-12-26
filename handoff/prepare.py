"""Opt-in setup. Only fetch checksum-pinned public sources into ignored local storage."""
import hashlib
from pathlib import Path
import tarfile
import tempfile
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1] / "local" / "upstream"
PROJECTS = [
    ("txmu/zhicang", "b0c671e5a7005cedfce1f3c7ffb97501bc52368c",
     "02229a8912f4b2c78663bd2228ba429a215cbfa0dd8693d55be4911b61591008"),
    ("emberian/swarmholler", "a0fd31ef9ee5357df8ebf9f240651c63983aa87c",
     "e5043538683d86421c5817f1a728646e0baf0f568d3f7c47c6d5d7e72167003f"),
    ("zhuangbiaowei/open-book-search", "cc86d00ba4cb9cc593287b2ea86d023c0f99c6f3",
     "4349b094b854f4fa7b1f873e576ea8e9367853a1b915cb4bf618b1f54d1ec200"),
]


def check(path, expected):
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
            raise ValueError(f"Unrecognized archive for {path.name}. Review upstream before updating.")


def prepare(name, folder, url, expected):
    archive = ROOT / (name + ".tar.gz")
    with tempfile.TemporaryDirectory(dir=ROOT) as temp:
        if not archive.exists():
            pending = Path(temp) / archive.name
            with urlopen(url, timeout=60) as response, pending.open("xb") as out:
                while data := response.read(65536):
                    out.write(data)
                    if out.tell() > 50_000_000:
                        raise ValueError("Oversized source archive")
            check(pending, expected)
            pending.rename(archive)
        check(archive, expected)
        with tarfile.open(archive) as source:
            if not all(item.isdir() or item.isfile() for item in source):
                raise ValueError("Expected ordinary source files")
            source.extractall(temp, filter="data")
        dest = ROOT / name
        clean = Path(temp) / folder
        if not dest.exists():
            clean.rename(dest)
        else:
            for file in clean.rglob("*"):
                if file.is_file() and file.read_bytes() != (dest / file.relative_to(clean)).read_bytes():
                    raise ValueError(f"Existing local source differs from {folder}")
        print("Verified", folder)


if __name__ == "__main__":
    ROOT.mkdir(parents=True, exist_ok=True)
    for project, version, digest in PROJECTS:
        name = project.split("/")[1]
        prepare(name, f"{name}-{version}", f"https://codeload.github.com/{project}/tar.gz/{version}", digest)
    prepare("zhconv", "zhconv-1.4.3",
            "https://files.pythonhosted.org/packages/25/47/c8ae2d5d4025e253211ff3d8c163f457db1da94976cb582337a5ab76cb87/zhconv-1.4.3.tar.gz",
            "ad42d9057ca0605f8e41d62b67ca797f879f58193ee6840562c51459b2698c45")
