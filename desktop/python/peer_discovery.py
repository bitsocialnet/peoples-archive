"""BitTorrent peer discovery for the private trial, separate from PKC/IPFS.

The BEP 5 key is the v1 swarm ID. Both hybrid IDs and the file SHA-256
are checked separately. Router addresses bootstrap lookups for all works.
No book-specific peer address appears in an index.
"""
import time

import libtorrent as lt
from modelswarm.engine import InterruptedDownload, session_settings
from modelswarm import hybrid


def check_routers(ports):
    if (type(ports) is not list or not 1 <= len(ports) <= 5
            or any(type(p) is not int or not 1024 <= p <= 65535 for p in ports)
            or len(set(ports)) != len(ports)):
        raise ValueError("Invalid private routing table")


def router(ports, *, transient=False, download=False):
    # Restrict listeners and both datagram and TCP traffic to loopback.
    # These peers share an IP, so use a private DHT without subnet diversity.
    category = lt.alert.category_t
    cfg = {**session_settings(False, 0), "enable_dht": True, "dht_bootstrap_nodes": "",
           "outgoing_interfaces": "127.0.0.1", "listen_interfaces": "127.0.0.1:0",
           "enable_incoming_tcp": False, "enable_outgoing_tcp": download,
           "dht_read_only": transient,
           "dht_restrict_routing_ips": False, "dht_restrict_search_ips": False,
           "dht_ignore_dark_internet": False, "dht_block_ratelimit": 1000,
           "apply_filter_to_dht": True,
           "alert_mask": int(category.dht_operation_notification | category.dht_notification
                             | category.status_notification | category.storage_notification
                             | category.error_notification)}
    node = lt.session(cfg)
    allowed = lt.ip_filter()
    allowed.add_rule("0.0.0.0", "255.255.255.255", 1)
    allowed.add_rule("::", "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", 1)
    allowed.add_rule("127.0.0.1", "127.0.0.1", 0)
    node.set_ip_filter(allowed)
    for port in ports:
        node.add_dht_node(("127.0.0.1", port))
    return node


def receive(torrent, folder, routers, emit, stop, timeout=28):
    """Reuse ModelSwarm's transfer policy with incremental BEP 5 lookups.

    An empty first response or a peer that has left is not final. Keep the
    same torrent handle so new endpoints can complete partially received data.
    In the late-seed test a stale DHT node delayed announce_peer for 16.2 s.
    Allow for that traversal before declaring the swarm unavailable.
    """
    check_routers(routers)
    session = router(routers, transient=True, download=True)
    key = torrent.info_hashes().v1
    params = lt.add_torrent_params()
    params.ti, params.save_path = torrent, str(folder)
    flags = lt.torrent_flags
    params.flags &= ~(flags.paused | flags.auto_managed)
    # Explicit read-only lookups. No torrent announce until a user opts in.
    params.flags |= (flags.disable_dht | flags.disable_lsd | flags.disable_pex | flags.apply_ip_filter
                     | flags.override_trackers | flags.override_web_seeds)
    handle = session.add_torrent(params)
    started = time.monotonic()
    again = started + .15
    expires = started + timeout
    stats = None
    seen = set()
    try:
        while True:
            if stop.is_set():
                raise InterruptedDownload("Cancelled")
            now = time.monotonic()
            if now >= expires:
                raise TimeoutError("No complete transfer")
            if stats is None and now >= again:
                session.dht_get_peers(key)
                again = now + (.6 if now - started < 3 else 1.5)
            for event in session.pop_alerts():
                if isinstance(event, (lt.file_error_alert, lt.torrent_error_alert, lt.listen_failed_alert)):
                    raise RuntimeError(event.message())
                if stats is not None and isinstance(event, lt.torrent_paused_alert):
                    return stats
                if stats is None and isinstance(event, lt.dht_get_peers_reply_alert) and event.info_hash == key:
                    for peer in event.peers():
                        host, port = peer
                        if (host == "127.0.0.1" and 1024 <= port <= 65535 and port not in routers
                                and peer not in seen and len(seen) < 32):
                            seen.add(peer)
                            handle.connect_peer(peer)
                            emit("candidates", count=len(seen))
            status = handle.status()
            if status.errc.value():
                raise RuntimeError(status.errc.message())
            if stats is None and status.is_seeding:
                stats = dict(downloaded=status.total_payload_download, uploaded=status.total_payload_upload)
                handle.pause()
                expires = time.monotonic() + 10
            time.sleep(.025)
    finally:
        session.pause()
        session.remove_torrent(handle)


def seed(torrent, folder, routers, emit, stop):
    check_routers(routers)
    announce = router(routers, transient=True)
    key = torrent.info_hashes().v1

    class Advertiser:
        port = None
        next_update = 0
        attempts = 0

        def on_ready(self, event, **info):
            if event == "seeding":
                _, self.port = hybrid.address(info["peer"])
                self.next_update = time.monotonic() + .15
            emit(event, **info)

        def is_set(self):
            if stop.is_set():
                return True
            if self.port and time.monotonic() >= self.next_update:
                announce.pop_alerts()
                announce.dht_announce(key, self.port)
                self.attempts += 1
                self.next_update = time.monotonic() + (.45 if self.attempts < 3 else 300)
            return False

    service = Advertiser()
    try:
        return hybrid.exchange(torrent, folder, 0, [], 86400, service.on_ready, service)
    finally:
        announce.pause()
