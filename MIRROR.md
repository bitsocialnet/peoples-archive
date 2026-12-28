# Put People's Archive on your own domain

The website is a folder of plain files. It needs no database, no account and no server program, so any web host will do. Every copy works on its own: if the site you took it from disappears, yours stays.

## 1. Get the files

Any of these gives you the same folder, about 110 MB:

- On the website, open "Keep it alive" and choose "Download the site". This also works when the website itself is gone, if your browser kept the app.
- In the Mac app, open "Keep it alive" and choose "Save the site".
- From the source code, with Node.js 24.2 or later:

      corepack yarn install
      corepack yarn build

  The files are then in the folder `build`. The source code comes without the list of books, which is too large for Git. `catalogue/README.md` says how to make it. Or copy the folder `catalogue` from any other copy of the site.

## 2. Upload the folder

Put the contents of the folder at the top of a website or in a folder of one. Both work, because all addresses inside are relative.

- Use HTTPS. Browsers don't let a page check files or work offline without it. Most hosts set it up for you.
- Serve the files exactly as they are. Turn off anything that rewrites pages, such as minifying or added scripts.
- Keep `index.html` as the page that opens first.
- No file is larger than 2 MB, and there are about 110 files, so free plans of static hosts are usually enough.

To try it on your own computer first, open a terminal in the folder, run `python3 -m http.server` and open http://localhost:8000.

## 3. Tell people

Readers only find your copy if they know its address, so share it wherever they look for books.

## Good to know

- Books are not in the folder, only the list of books. Readers get books from each other and from archive.org.
- Your host sees who visits, and may receive complaints about what the list names. The included list only has books that the Internet Archive marks as out of copyright in the United States. The rules in your country may differ.
- To update your copy, replace all files with a newer folder. Upload `index.html`, `files.json` and `service.js` last. Readers get the new version the next time they open your site.
- To check a copy that you got from someone else, compare it with a copy you trust. The app checks the list of books by itself, but nothing checks the program for you.
- To offer a different list of books, replace the folder `catalogue`, or leave it out and tell your readers which collections to add.
