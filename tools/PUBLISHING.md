# Publish a project sheet

Run these commands from the portfolio folder. The website is read-only for visitors. Publishing requires write access to the repository or host. Keep private drafts outside the published folder.

1. Install the renderer once with `python -m pip install -r tools/requirements.txt`.
2. Add a UTF-8 file such as `reports/my-board.md`. Use lowercase letters, digits and hyphens in the filename. Start with a plain title on the first line.

   ```md
   # My Board

   A short description.

   2026 · [Repository](https://github.com/your-account/my-board)

   ## Design

   Write the report here.
   ```

3. Run `python tools/build_reports.py` after editing, adding or removing reports. It regenerates `reports.js`. File Explorer, the KiCad project tree and search use that list in filename order. Each project gets its own schematic and report. Only projects with a layout configured in `common.js` and `viewer/die.js` have a PCB viewer. Keep `aceputer.md` and `aceputerv2.md` at their current paths for the report links in PCB Editor.
4. Edit `about/<slug>.md` for the project-specific About Me sheet at `#about/<slug>`. Keep the same slug as the matching report. Rebuild after edits. The standalone About Me window is separate.
5. Edit the root `README.md` for the XP Simple view and rerun `python tools/build_reports.py`. Its Projects link (`#simple/projects`) lists every generated KiCad project file in Explorer.
6. Run the local server with `npm start` and check both views on the same origin at `http://localhost:3000/#welcome`. Test a direct link such as `#simple/project/aceputerv2` or `#pcb/aceputer`. Publish the updated Markdown, generated `reports.js`, and any new assets with the rest of the site.

Use Markdown for links, images, tables and fenced code. Raw HTML appears as text. Relative media paths start in the folder containing `index.html`. The names `simple`, `desktop`, `explorer`, `kicad`, `welcome`, `index`, `root`, `about`, `projects`, `resume`, `gds`, `gds-aceputer` and the prefixes `proj-` and `report-proj-` are reserved for navigation.
