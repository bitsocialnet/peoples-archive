"""Can a previously pinned Zhicang peer introduce an unfamiliar PKC publisher?"""
from contextlib import closing, ExitStack
from copy import deepcopy
import json
import os
from pathlib import Path
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from curator import append
from reader import compact, install, require, verify, verify_record

for key in list(os.environ):
    if key.startswith("ZC_"):
        del os.environ[key]
sys.path.insert(0, str(HERE.parent / "local/upstream/zhicang"))
import library
import reader_hub as news

GROUP = "zhicang.library"


def publish(node, subject, body):
    # The complete tiny history fits inside a regular public Netnews post.
    news.post_article(node, [GROUP], subject, body.decode())
    events = news.export_news_events(node)["events"]
    event, = (e for e in events if e["payload"]["body"]["newsgroups"] == [GROUP])
    return event


def accept(reader, event, expected):
    try:
        count = news.import_news_events(reader, reader.root, [event])["accepted"]
    except PermissionError as exc:
        require(expected is None and "publisher not pinned" in str(exc), "unexpected refusal")
        return
    require(count == expected, "unexpected event accepted")


def choose(home, old, policy, subject):
    # Only the reader's own retained library and the previous trust file are inputs.
    with closing(library.Library(home)) as reader:
        articles = news.list_articles(reader, GROUP)["articles"]
        options = {a["body"] for a in articles if a["subject"] == subject}
    if len(options) != 1:
        print(f"{home.name}: {len(options)} recommendations, no unique choice")
        return None
    data = options.pop().encode()
    writer, tip, header = verify_record(json.loads(data)[-1]["record"])
    require(header["parent"] == policy["checkpoint"], "wrong parent")
    path = home / "comparison.db"
    install(path, old, policy)
    try:
        install(path, data, policy)
    except ValueError as exc:
        require("approval" in str(exc), "unexpected refusal")
    else:
        raise ValueError("a recommendation alone may not change accepted history")
    # Simulate the reader agreeing to this precise proposal. No key is passed by the test driver.
    selected = deepcopy(policy)
    selected["follow"][policy["checkpoint"]] = writer
    editions, actual = install(path, data, selected)
    require(tip == actual and set(editions) == {46, 41445, 42324}, "unexpected continuation")
    print(f"{home.name}: verified new key {writer[:16]}… after selection, {editions[42324]['title']}")
    return tip


def run(root):
    example = HERE / "example"
    old = compact(json.loads((example / "history.json").read_bytes())[:2]).encode()
    policy = json.loads((example / "reader-choice.json").read_bytes())
    policy["follow"].pop(policy["checkpoint"])
    _, previous = verify(old, policy)
    subject = f"I recommend this continuation of {previous}"
    first, second, both, neither = [root / p for p in ("reader-1", "reader-2", "both", "neither")]
    selections = {first: [0], second: [1], both: [0, 1], neither: []}
    with ExitStack() as stack:
        readers = [(stack.enter_context(closing(library.Library(home))), pins)
                   for home, pins in selections.items()]
        with tempfile.TemporaryDirectory() as temp, ExitStack() as contacts:
            editors = [contacts.enter_context(closing(library.Library(Path(temp) / p))) for p in ("a", "b")]
            # Pin the two sources in different combinations BEFORE generating the new curator keys.
            for reader, pins in readers:
                for i in pins:
                    news.register_news_peer(reader, reader.root, editors[i].fabric.public, [GROUP])
            row = json.loads((example / "editions.jsonl").read_bytes().splitlines()[-1])
            alternate = dict(row, title="Frankenstein, or The Modern Prometheus")
            releases = [append(old, policy, record) for record in (row, alternate)]
            events = [publish(editor, subject, data) for editor, (data, _) in zip(editors, releases, strict=True)]
            tips = [entry["digest"] for _, entry in releases]
            require(len(set(tips)) == 2, "need competing successors")
        require(not Path(temp).exists(), "original news publishers still present")
        # A courier can deliver both public events after their authors have gone.
        for reader, pins in readers:
            for i in (1, 0):
                accept(reader, events[i], 1 if i in pins else None)
                if i in pins:
                    accept(reader, events[i], 0)
    require(choose(first, old, policy, subject) == tips[0], "wrong recommendation")
    require(choose(second, old, policy, subject) == tips[1], "wrong recommendation")
    for path in (both, neither):
        require(choose(path, old, policy, subject) is None, "silent selection")
    print("PASS  two preselected peers, two new keys, unpinned senders rejected, duplicate events ignored")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        run(Path(temp))
