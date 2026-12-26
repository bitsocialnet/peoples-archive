"""Regression checks use real local signatures and synthetic edition metadata."""
from copy import deepcopy
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from contextlib import closing

from cryptography.exceptions import InvalidSignature

from curator import append, bridge, cross_check, header
from reader import compact, digest, install, open_work, verify


def row(pg):
    return dict(pg=pg, title="Example", author="Editor", year=1818, bytes=2, sha256=digest(b"ok"), cid="b" + "a"*58)


class Handoff(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.first, founder = append(None, None, row(1))
        cls.root = {"root": founder["digest"], "follow": {}}
        cls.second, writer = append(cls.first, cls.root, row(2))
        cls.policy = {"root": founder["digest"], "follow": {founder["digest"]: writer["address"]}}
        cls.head = writer["digest"]
        cls.third, newcomer = append(cls.second, cls.policy, row(3))
        cls.chosen = deepcopy(cls.policy)
        cls.chosen["follow"][cls.head] = newcomer["address"]

    def test_two_verifiers(self):
        editions, _ = verify(self.third, self.chosen)
        self.assertEqual(list(editions), [1, 2, 3])
        self.assertEqual(len(set(cross_check(self.third))), 3)

    def test_reader_picks_successor(self):
        with self.assertRaisesRegex(ValueError, "approval"):
            verify(self.third, self.policy)
        with self.assertRaisesRegex(ValueError, "root"):
            verify(self.second, dict(self.policy, root="0"*64))
        with self.assertRaisesRegex(ValueError, "stale"):
            verify(self.first, dict(self.policy, checkpoint=self.head))

    def test_two_successors_can_disagree(self):
        # A fourth signer also extends the same parent. A valid signature and the
        # same revision number cannot displace an accepted sibling.
        other, alternate = append(self.second, self.policy, row(4))
        fork = deepcopy(self.policy)
        fork["follow"][self.head] = alternate["address"]
        with self.assertRaisesRegex(ValueError, "approval"):
            verify(other, self.chosen)
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "swarmholler.db"
            original, head = install(path, self.third, self.chosen)
            with self.assertRaisesRegex(ValueError, "conflicting"):
                install(path, other, fork)
            branch, tip = install(Path(work) / "other.db", other, fork)
            self.assertEqual(list(original), [1, 2, 3])
            self.assertEqual(list(branch), [1, 2, 4])
            self.assertNotEqual(tip, head)
            self.assertEqual(install(path, self.third, self.chosen), (original, head))

    def test_wrong_parent_and_replay(self):
        third = json.loads(self.third)
        with self.assertRaisesRegex(ValueError, "ancestry"):
            verify(compact([third[0], third[2]]).encode(), self.chosen)
        with self.assertRaisesRegex(ValueError, "ancestry"):
            verify(compact(third + [third[-1]]).encode(), self.chosen)

    def test_edited_snapshot_and_signature(self):
        data = json.loads(self.second)
        data[-1]["rows"][1]["year"] = 1831
        with self.assertRaisesRegex(ValueError, "snapshot"):
            verify(compact(data).encode(), self.policy)
        data = json.loads(self.second)
        post = json.loads(data[-1]["record"])
        post["timestamp"] += 1
        data[-1]["record"] = compact(post)
        with self.assertRaises(InvalidSignature):
            verify(compact(data).encode(), self.policy)
        post["signature"]["signedPropertyNames"].remove("content")
        data[-1]["record"] = compact(post)
        with self.assertRaisesRegex(ValueError, "coverage"):
            verify(compact(data).encode(), self.policy)

    def test_honest_signature_is_insufficient(self):
        for rows, reason in (([row(3)], "lost"), ([row(1), row(1)], "edition ID")):
            signed = bridge("sign", header(rows, 3, self.head))
            approval = deepcopy(self.policy)
            approval["follow"][self.head] = signed["address"]
            chain = json.loads(self.second) + [{"record": signed["raw"], "rows": rows}]
            with self.assertRaisesRegex(ValueError, reason):
                verify(compact(chain).encode(), approval)

    def test_rollback_and_unselected_branch(self):
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "swarmholler.db"
            install(path, self.second, self.policy)
            with self.assertRaisesRegex(ValueError, "approval"):
                install(path, self.third, self.policy)
            with self.assertRaises(ValueError):
                install(path, self.third[:-1], self.chosen)
            with self.assertRaisesRegex(ValueError, "stale"):
                install(path, self.first, self.policy)
            with closing(sqlite3.connect(path)) as db:
                self.assertEqual(db.execute("SELECT head FROM accepted").fetchone()[0], self.head)
                self.assertEqual(db.execute("SELECT count(*) FROM words WHERE words MATCH 'Example'").fetchone()[0], 2)
            install(path, self.third, self.chosen)

    def test_wrong_content(self):
        with self.assertRaisesRegex(ValueError, "wrong book"):
            open_work(row(1), b"no")

    def test_ambiguous_envelope(self):
        with self.assertRaisesRegex(ValueError, "duplicate JSON"):
            verify(self.first.replace(b'{"record"', b'{"record":null,"record"', 1), self.root)


if __name__ == "__main__":
    unittest.main(verbosity=2)
