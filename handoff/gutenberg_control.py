"""Ask OpenBookSearch for Frankenstein, with its live HTTP transport disabled."""
import asyncio
import gzip
from hashlib import sha256
from pathlib import Path
import sys
import tempfile

import httpx

LOCAL = Path(__file__).resolve().parents[1] / "local"
PKG = LOCAL / "upstream/open-book-search/packages"
sys.path[:0] = [str(LOCAL / "upstream/zhconv"), str(PKG / "core"), str(PKG / "adapters")]
from obs_adapters.config import SourceConfig
from obs_adapters.gutenberg import GutenbergAdapter
from obs_core.models import AdapterQuery


async def run(path):
    data = gzip.decompress(path.read_bytes()) if path.suffix == ".gz" else path.read_bytes()
    print("Gutenberg CSV", len(data), "bytes", sha256(data).hexdigest())
    calls = []

    def offline(request):
        calls.append(request.url.host)
        raise httpx.ConnectError("simulation: no network", request=request)

    with tempfile.TemporaryDirectory() as temp:
        cache = Path(temp) / "pg_catalog.csv"
        cache.write_bytes(data)
        config = SourceConfig(source_id="gutenberg", options={"catalog_cache_path": str(cache)})
        async with httpx.AsyncClient(transport=httpx.MockTransport(offline)) as client:
            async with GutenbergAdapter(config, client=client) as adapter:
                result = await adapter.search(AdapterQuery(text="Frankenstein", page_size=50))
        if not calls or set(calls) != {"gutendex.com"}:
            raise RuntimeError(f"Unexpected live search route {calls}")
        hits = {r.source_record_id: r for r in result.records}
        for pg in ("41445", "42324"):
            r = hits[pg]
            if r.extra["catalog"] != "pg_catalog.csv" or "Shelley" not in " ".join(r.authors):
                raise ValueError(f"Wrong source or author for {pg}")
            print(f"#{pg}  {r.title!r}  issued={r.extra['issued']}  published_year={r.published_year}")
        print(f"PASS  native CSV fallback returned both records among {result.total} matches, no HTTP traffic")


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else LOCAL / "pg_catalog-2026-12-20.csv.gz"
    asyncio.run(run(path))
