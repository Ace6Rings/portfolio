---
name: portfolio-content
description: Edit Steven Xie’s XP and KiCad portfolio content. Use for project reports, technical details, images, README links, project listings, résumé versions, About Me, contact links, credits, and site copy. Includes rebuilding and checking published content.
---

# Edit portfolio content

Work from the repository root. Read the relevant source and `tools/PUBLISHING.md`. Check `git status --short` first and preserve unrelated work. The site has one XP desktop. Simple view is its README.md window.

Use supplied material and existing project sources. Preserve Steven’s first-person voice, exact measurements, units, and distinctions between design goals and verified results. If a specific replacement file or fact is missing, ask for it while completing independent edits. Leave placeholders alone unless the user requests their content. Keep drafts, private contact details, and unselected résumé versions outside the served tree. Editing files does not imply publishing, pushing, or contacting anyone.

## Choose the source

| Content | Edit here | Check here |
| --- | --- | --- |
| Project name, report, specs, tables, repository links, badges, figures | `reports/<slug>.md` | `#report/<slug>`, `#notepad/<slug>` |
| Simple view introduction, links and descriptions | Root `README.md` | `#simple`, `#simple/projects` |
| Welcome, Start, desktop labels, Explorer, profile link | `pc/shell.js` | `#welcome`, `#desktop`, `#explorer/projects` |
| Project manager description, die size label, preview | `boards` in `common.js` | `#project/<slug>`, `#pcb/<slug>` |
| Project files, hierarchy, captions, report reader | `desktop.js`, `workbench.html` | `#schematic/<slug>` and linked sheets |
| About Me, résumé, downloads | Follow the personal content workflow below | Desktop and project routes |
| Page title, social description, profile, credits | `index.html`, `workbench.html`, `pc/shell.js`, `README.md`, `metadata.json`, `pc/CREDITS.txt`, `icons/NOTICE.txt` as relevant | Check the actual title after routing and each changed link |

Search for the old value or filename before editing. A profile link and a project repository link can point to different destinations. Keep these distinct. Match the requested scope and retain the XP and KiCad window behavior.

## Reports and project listings

- A report starts with `# Project title` on line one and has a nonempty Markdown body. The title becomes the project name. The filename stem is the stable ID. For instance, AceputerV2 uses `aceputerv2`. Preserve IDs for ordinary title changes so bookmarks keep working.
- New reports automatically populate Explorer, search, and the project tree after rebuilding. Use lowercase letters and digits with single hyphens between words. Check reserved names in `tools/build_reports.py`. Keep résumé and personal pages out of `reports/` because every Markdown file there becomes a project.
- The worksheet image in `drawing.js` uses `pc/<exact project title>.svg`. Check the filename, capitalization and the title block inside the artwork after adding or renaming projects. Use the correct worksheet or provide a suitable generated frame. Avoid showing another project's title block.
- For an explicit ID rename or removal, trace references through `common.js`, `pc/shell.js`, `desktop.js`, figure paths, and `viewer/die.js`. Preserve existing shared links with aliases where appropriate. Check both Explorer lists. Only add a board when its actual layout and viewer configuration are available. The current viewer selects project-specific data and can fall back to the wrong chip for an unknown ID.
- Markdown allows tables and strikethrough. Raw HTML is disabled. Keep code fences, opcodes, math and table columns intact. Notepad loads raw Markdown separately. A change to generated HTML alone will diverge from it.

## Replace images

1. Identify the exact figure by its heading, surrounding text, URL and caption. Inspect the supplied asset and match it to the right project and revision. Distinguish a report figure from a live layout, worksheet, wallpaper, icon or badge.
2. For report figures, prefer public, versioned assets such as `public/assets/aceputerv2/cordic-timing.webp`. Link from the site root with `![CORDIC timing diagram](public/assets/aceputerv2/cordic-timing.webp)`. Use forward slashes and exact case. Avoid machine paths and leading slashes that break subdirectory hosting. A filename change helps when replacing cached images.
3. Keep supplied diagrams and screenshots legible at full resolution. Update relevant alt text, captions, references and credits. Preserve live badges unless asked to change them. Check other references before retiring an asset.
4. For chip imagery, `common.js` supplies the preview. `viewer/die.js` selects lite/detail textures, dimensions, units and layout sources. Preserve registration with metal and layer data. Avoid replacing geometry or interactive textures for a report screenshot request.
5. For desktop art, inspect `pc/shell.css`, `pc/shell.js` and light/dark icon pairs in `icons/`. Verify cropping, transparency and attribution.

## Add or update a résumé or About Me

- Inspect the current implementation first. Standalone `#resume` and `#about` are handled in `pc/shell.js` by the XP window factory. Project sheets `#resume/<slug>` and `#about/<slug>` use `openProject` and `showPage` in `desktop.js`. These are separate documents. Changing a README link alone does not populate either view.
- For a first implementation requested by the user, use a shared public source for both surfaces unless the user wants different content. A PDF can live at `public/resume/<version>.pdf`. Use the approved file unchanged when the task is to upload or replace it. For Markdown, use a dedicated source outside the report folder, render it through the existing builder and consume the generated value in both windows. Avoid duplicate copies of the résumé text.
- For multiple résumés, use distinct filenames and clear labels. Keep the existing default unless the user specifies a new one. If the choice matters and is unclear, ask. Update the active preview, open and download targets together. Avoid publishing older versions without permission.
- Keep the README, Start, desktop and Explorer links working. Give embedded PDFs a titled viewer and a direct open/download fallback on mobile. Check that project sheets show the personal page title and that any download returns the requested résumé. The existing report download action points to `reports/<project.id>.md` and must stay specific to reports.
- Verify names, dates, links, selectable text, pagination and visibility of public contact details against the supplied source. Retain unrelated placeholders.

## Build and verify

Run from the repository root. Use the environment's Python launcher and install the pinned dependency in a local environment if missing.

```sh
python -m pip install -r tools/requirements.txt
python tools/build_reports.py
python .agents/skills/portfolio-content/scripts/check_content.py
```

Rebuild after Markdown or generator edits. Include the regenerated `reports.js` in the change. Avoid hand edits to that file. The checker compares an isolated rebuild and checks local Markdown asset and file references. It skips external URLs and hash routes. Check those separately. The npm build only checks server syntax.

Serve the site over HTTP on one origin using the existing server (`npm start` with dependencies installed). Open the changed routes in a browser. Test navigation from README and normal Explorer, inspect narrow and wide layouts, scroll lazy images into view, and open any changed downloads. Verify the manager and editors still open independently when relevant. Review `git diff --check`, the diff, and untracked assets. Report what changed, what passed, and anything unverified.
