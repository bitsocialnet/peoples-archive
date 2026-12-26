"""Fixture sources. The only network action is the explicit setup below."""
import hashlib
from pathlib import Path
from urllib.request import urlopen


SOURCES = Path(__file__).resolve().parents[1] / "local/readers-sources"
BOOKS = {
    46: ("A Christmas Carol", "Charles Dickens", 1843,
         "8c36b93723d454982df045ec0efdf2664e5a48e6b5e2f670e883575f75ad0cc8"),
    41445: ("Frankenstein", "Mary Wollstonecraft Shelley", 1818,
            "85a886149fa00299886418735122ffe3948bd9c1a14d9c501047787b5067db88"),
    42324: ("Frankenstein", "Mary Wollstonecraft Shelley", 1831,
            "a94b1be5cf19ad0b9965577b86f683f8ee898bb8b0effe964bbd7421cd80abb5"),
}


def source(pg, download=False):
    path = SOURCES / f"{pg}.txt"
    if not path.exists() and download:
        with urlopen(f"https://www.gutenberg.org/cache/epub/{pg}/pg{pg}.txt", timeout=40) as response:
            data = response.read(3_000_001)
    else:
        data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != BOOKS[pg][3]:
        raise ValueError(f"Gutenberg #{pg} changed. Review the edition and update the pin explicitly.")
    if not path.exists() and download:
        with path.open("xb") as out:
            out.write(data)
    return data


if __name__ == "__main__":
    SOURCES.mkdir(exist_ok=True, parents=True)
    for book in BOOKS:
        print("Verified", book, len(source(book, download=True)), "bytes")
