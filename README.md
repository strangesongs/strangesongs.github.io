# strangesongs site ("jcrtll")

tracking what i read, watch, and see across each year, plus links to music and other projects.

- content lives in `content/` as markdown, one folder per year
- `npm run build` generates the site into `dist/`; `npm run serve` previews it
- pushing to `main` builds and deploys `dist/` to GitHub Pages
- to add a book, film or show: double-click `add entry.app` (or `npm run add`), fill in the form, submit. it commits + pushes for you
- to change how it looks: edit `style.css`, then `npm run build`
- the theater/website/venue dropdowns come from `content/places.md`

see `CLAUDE.md` for the content format and how the build works.

## photography

the photography portfolio is its own project: [whatwesee](https://github.com/strangesongs/whatwesee), served at [whatweseeiswhatweare.com](https://whatweseeiswhatweare.com/).
