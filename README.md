<!-- ./README.md -->

# Table Checkboxes

Table Checkboxes adds clickable checkboxes to tables in Obsidian. They work in Live Preview and Reading view. To add one, type `- [ ]` in a cell or right-click the cell in Live Preview and choose **Paragraph → Task list**.

![Checkboxes in an Obsidian table and the Task list menu](assets/screenshot.png)

- **Version** 1.1.1
- **Developer** Egor Urban
- **License** [MIT](LICENSE)

## Build

You need Node.js, npm, and Python 3. Run these commands in the project folder:

```sh
npm ci
python3 build.py
```

On Windows, use `py -3 build.py` for the second command.

## Install

1. Copy the files from `build/md-table-checkboxes-1.1.1/` into `<vault>/.obsidian/plugins/md-table-checkboxes/`.
2. In Obsidian, open **Settings → Community plugins** and turn on **Table Checkboxes**.

When the plugin is in the Obsidian Community plugins store, you can install it from there.
