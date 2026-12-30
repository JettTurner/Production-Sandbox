# What's new in Folder Hierarchy Studio

Newest first. Each version is a `## X.Y.Z (date)` heading with a `- ` line per change, written for the people using the app.
`bump-version.ps1` starts each new version's list from the commit messages since the last version, for you to edit.

## 0.3.0 (2026-12-30)

- A start screen: pick what you are organizing (a studio, video, photo shoots, freelance work, a company with offices, books, personal files or nothing yet), type your own names and see the folders before you begin
- Design: name the layers your folders are sorted by, like clients, then years, then projects, then departments. Add, number, reorder or remove them and every folder follows, in one live list beside them
- A layer can be different for each folder above it, like the regions of each country
- Edit by hand: change any folder in the list. It says how many places a change reaches, and can change only one
- Try it: walk one job through your folders with everyday questions, like where a file goes and what happens when a client asks for changes. It points at what doesn't hold up, with icons or a list
- Everything you make is kept in the app and listed on the start screen, saved to a file or not
- Older files open as they were. "Find the layers" can turn folders that repeat into layers without changing any of them
- The three-pane editor with blocks, columns and the .fh text is now under the menu as Blocks editor
- The app is light by default. The dark theme is under the menu

## 0.2.1 (2026-11-16)

- Update package-lock.json
- Light theme, one tidy stylesheet, docs for the new features

## 0.2.0 (2026-11-16)

- New three-pane layout: Root and templates on the left, one editor in the middle, what will be created on the right
- Create folders now shows a dry run first: what is new, what already exists, and any conflicts
- Create a single template on its own, optionally inside one new folder
- Names Windows can't create are flagged before anything is written
- Comments in a .fh file are kept when you edit in the tree
- A name ending in `/` is a folder even if it contains a dot (`v1.2/`)
- Save writes back to the file you opened instead of asking every time
- Folders you collapsed stay collapsed while you edit
- Phone layout with bottom tabs
- Three ways to look at a structure: Columns, List and Blocks
- Blocks shows folders nested inside folders, as deep as they go; only reusable blocks are drawn as bricks
- A path back at the top whenever you go into a block, the same in every view
- New asks a few plain questions and builds the structure for you; it can also start from a folder you already have
- Fill-in names: a folder called `{Client}` or `{yymmdd}_{Project}` asks for the words when you create it
- Find a folder by name with Ctrl+F
- Drag to rearrange in every view; on a phone, tap Move and then tap where it goes
- The app reopens what you were working on, and Open lists recent files
- Light theme, under the menu
- What's new, under the menu
