// How readers with a browser and readers with the Mac app find each other.
//
// Browsers only exchange books over WebRTC. A tracker introduces them: it sees
// the address of everyone who gets or shares a book, and the book's torrent ID,
// but never the book itself. These two are open to anyone and belong to other people.
export const readerTrackers = ['wss://tracker.openwebtorrent.com', 'wss://tracker.webtorrent.dev'];
// Tells a browser its own public address, which most home networks hide from it.
// The Mac app's BitTorrent library uses the same server.
export const addressServer = 'stun:stun.l.google.com:19302';
