// ./src/main.ts

/*
Version: 1.1.1
Project: Table Checkboxes
License: MIT
Developer: Egor Urban
*/

import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { App, Command, Editor, MarkdownPostProcessorContext, Menu, MenuItem, Platform, Plugin, TFile } from "obsidian";

const CHECKBOX_PATTERN = /- \[([ xX])\]/g;
const SEPARATOR_PATTERN = /^\s*:?-{3,}:?\s*$/;
const TABLE_CELL_SELECTOR = ".markdown-source-view.is-live-preview .cm-table-widget :is(td, th)";

type CellRange = { from: number; to: number };
type CellChange = (row_index: number, cell_index: number, token_index: number, old_token: string) => void;
type InternalMenuItem = MenuItem & { section?: string; iconEl?: HTMLElement; setSubmenu?(): Menu };
type InternalMenu = Menu & { items?: InternalMenuItem[]; submenuConfigs?: Record<string, { disabled?: boolean }> };



function get_cells(line: string): CellRange[] {
  const cells: CellRange[] = [];
  let cell_start = 0;
  let slash_count = 0;

  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === "\\") {
      slash_count++;
      continue;
    }
    if (char === "|" && slash_count % 2 === 0) {
      cells.push({ from: cell_start, to: index });
      cell_start = index + 1;
    }
    slash_count = 0;
  }
  cells.push({ from: cell_start, to: line.length });

  if (line.trimStart().startsWith("|")) {
    cells.shift();
  }
  if (line.trimEnd().endsWith("|")) {
    cells.pop();
  }

  return cells;
}


function is_separator(line: string): boolean {
  const cells = get_cells(line);
  if (cells.length === 0) {
    return false;
  }

  for (const cell of cells) {
    if (!SEPARATOR_PATTERN.test(line.slice(cell.from, cell.to))) {
      return false;
    }
  }

  return true;
}


function get_headers(lines: string[]): number[] {
  const headers: number[] = [];
  for (let index = 0; index + 1 < lines.length; index++) {
    if (lines[index].includes("|") && is_separator(lines[index + 1])) {
      headers.push(index);
    }
  }

  return headers;
}


function get_token_change(line: string, cell_index: number, token_index: number, old_token: string): { from: number; to: number; insert: string } | null {
  const cell = get_cells(line)[cell_index];
  if (!cell) {
    return null;
  }

  const cell_text = line.slice(cell.from, cell.to);
  let match: RegExpExecArray | null;
  let current_index = 0;
  CHECKBOX_PATTERN.lastIndex = 0;
  while ((match = CHECKBOX_PATTERN.exec(cell_text)) !== null) {
    if (current_index === token_index) {
      if (match[0] !== old_token) {
        return null;
      }

      const from = cell.from + match.index;
      const insert = match[1] === " " ? "- [x]" : "- [ ]";

      return { from, to: from + match[0].length, insert };
    }
    current_index++;
  }

  return null;
}


function add_checkboxes(table: HTMLTableElement, on_change: CellChange): void {
  const rows = table.rows;

  for (let row_index = 0; row_index < rows.length; row_index++) {
    const cells = rows[row_index].cells;
    for (let cell_index = 0; cell_index < cells.length; cell_index++) {
      const cell = cells[cell_index];
      if (cell.querySelector(".md-table-checkboxes-input")) {
        continue;
      }

      const walker = cell.ownerDocument.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      const text_nodes: Text[] = [];
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        const blocked = node.parentElement?.closest("code, pre, a, input, textarea, [contenteditable='true']");
        if (!blocked || !cell.contains(blocked)) {
          text_nodes.push(node);
        }
      }

      let token_index = 0;
      for (const node of text_nodes) {
        const text = node.data;
        const fragment = cell.ownerDocument.createDocumentFragment();
        let last_index = 0;
        let changed = false;
        CHECKBOX_PATTERN.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = CHECKBOX_PATTERN.exec(text)) !== null) {
          changed = true;
          fragment.append(text.slice(last_index, match.index));
          const input = fragment.createEl("input");
          input.type = "checkbox";
          input.checked = match[1] !== " ";
          input.className = "task-list-item-checkbox md-table-checkboxes-input";
          input.dataset.token = match[0];
          input.setAttribute("aria-label", input.checked ? "Mark as incomplete" : "Mark as complete");
          const old_token = match[0];
          const token_index_at_click = token_index;
          const stop_press = (event: Event) => {
            event.preventDefault();
            event.stopPropagation();
          };
          input.addEventListener("pointerdown", stop_press);
          input.addEventListener("mousedown", stop_press);
          input.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            on_change(row_index, cell_index, token_index_at_click, old_token);
          });
          token_index++;
          last_index = match.index + match[0].length;
        }
        if (changed) {
          fragment.append(text.slice(last_index));
          node.replaceWith(fragment);
        }
      }
    }
  }
}


function find_live_header(view: EditorView, table: HTMLTableElement): number | null {
  let source_line: number;
  try {
    source_line = view.state.doc.lineAt(view.posAtDOM(table)).number - 1;
  } catch {
    return null;
  }

  const lines = view.state.doc.toString().split("\n");
  const headers = get_headers(lines);
  const row_count = table.tBodies[0]?.rows.length ?? 0;
  for (const header of headers) {
    if (source_line >= header && source_line <= header + row_count + 2) {
      return header;
    }
  }

  return null;
}


function insert_task_list(cell: HTMLTableCellElement): void {
  const table = cell.closest("table");
  const row = cell.closest("tr");
  const editor = table?.closest<HTMLElement>(".cm-editor");
  const view = editor ? EditorView.findFromDOM(editor) : null;
  if (!table || !row || !view || view.state.readOnly || !cell.isConnected) {
    return;
  }

  const header = find_live_header(view, table);
  const row_index = Array.from(table.rows).indexOf(row);
  if (header === null || row_index < 0) {
    return;
  }

  const row_offset = row_index === 0 ? 0 : row_index + 1;
  const line_number = header + row_offset + 1;
  if (line_number > view.state.doc.lines) {
    return;
  }

  const line = view.state.doc.line(line_number);
  const source_cell = get_cells(line.text)[cell.cellIndex];
  if (!source_cell) {
    return;
  }

  const cell_text = line.text.slice(source_cell.from, source_cell.to);
  if (/^\s*- \[[ xX]\]/.test(cell_text)) {
    return;
  }

  const leading_space = cell_text.match(/^\s*/)?.[0].length ?? 0;
  const position = line.from + source_cell.from + leading_space;
  const marker = cell_text.trim() ? "- [ ] " : "- [ ]";
  view.dispatch({ changes: { from: position, insert: marker } });
}


function find_editor_cell(editor: Editor) {
  const internal = editor as Editor & { cm?: EditorView; editorComponent?: { tableCell?: { cm: EditorView } } };
  const view = internal.editorComponent?.tableCell?.cm ?? internal.cm;
  if (!view || view.state.readOnly) {
    return null;
  }

  return view.dom.closest<HTMLTableCellElement>(TABLE_CELL_SELECTOR);
}


function enable_task_menu(menu: Menu, cell: HTMLTableCellElement) {
  const internal_menu = menu as InternalMenu;
  const paragraph = internal_menu.submenuConfigs?.["selection.paragraph"];
  if (paragraph) {
    const paragraph_items = internal_menu.items?.filter((item) => item.section?.startsWith("selection.paragraph.")) ?? [];
    const task = paragraph_items.find((item) => item.section === "selection.paragraph.list" && item.iconEl?.querySelector(".lucide-check-square, .lucide-square-check"));
    if (!task) {
      return false;
    }

    paragraph.disabled = false;
    for (const item of paragraph_items) {
      item.setDisabled(item !== task);
    }
    task.onClick(() => insert_task_list(cell));

    return true;
  }

  if (!internal_menu.items?.some((item) => item.section === "table")) {
    return false;
  }

  menu.addItem((item) => {
    const submenu = (item as InternalMenuItem).setSubmenu?.();
    if (submenu) {
      item.setTitle("Paragraph").setIcon("lucide-pilcrow").setSection("table");
      submenu.addItem((task) => task.setTitle("Task list").setIcon("lucide-check-square").onClick(() => insert_task_list(cell)));
    } else {
      item.setTitle("Task list").setIcon("lucide-check-square").setSection("table").onClick(() => insert_task_list(cell));
    }
  });

  return true;
}


function process_reading(table: HTMLTableElement, table_index: number, context: MarkdownPostProcessorContext, plugin: Plugin): void {
  const section = context.getSectionInfo(table);
  if (!section) {
    return;
  }

  const headers = get_headers(section.text.split("\n"));
  const header = headers[table_index] ?? headers[0];
  if (header === undefined) {
    return;
  }

  add_checkboxes(table, (row_index, cell_index, token_index, old_token) => {
    const file = plugin.app.vault.getAbstractFileByPath(context.sourcePath);
    if (!(file instanceof TFile)) {
      return;
    }

    const fresh_section = context.getSectionInfo(table);
    const fresh_headers = fresh_section ? get_headers(fresh_section.text.split("\n")) : [];
    const fresh_header = fresh_headers[table_index] ?? fresh_headers[0];
    if (!fresh_section || fresh_header === undefined) {
      return;
    }

    const row_offset = row_index === 0 ? 0 : row_index + 1;
    const line_index = fresh_section.lineStart + fresh_header + row_offset;
    void plugin.app.vault.process(file, (data) => {
      const lines = data.split("\n");
      const line = lines[line_index];
      if (line === undefined) {
        return data;
      }

      const change = get_token_change(line, cell_index, token_index, old_token);
      if (!change) {
        return data;
      }

      lines[line_index] = line.slice(0, change.from) + change.insert + line.slice(change.to);

      return lines.join("\n");
    });
  });
}



class LiveTableView {
  private readonly view: EditorView;
  private readonly observer: MutationObserver;
  private scheduled = false;

  constructor(view: EditorView) {
    this.view = view;
    this.observer = new MutationObserver(() => this.schedule());
    this.observer.observe(view.contentDOM, { childList: true, subtree: true, characterData: true });
    this.schedule();
  }


  update(update: ViewUpdate): void {
    if (update.docChanged || update.viewportChanged) {
      this.schedule();
    }
  }


  destroy(): void {
    this.restore();
    this.observer.disconnect();
  }


  private schedule(): void {
    if (this.scheduled) {
      return;
    }
    this.scheduled = true;
    this.view.dom.win.requestAnimationFrame(() => {
      this.scheduled = false;
      this.render();
    });
  }


  private render(): void {
    if (!this.view.dom.closest(".markdown-source-view.is-live-preview")) {
      this.restore();
      return;
    }

    this.observer.disconnect();
    try {
      const tables = this.view.contentDOM.querySelectorAll<HTMLTableElement>("table");
      for (const table of tables) {
        const header = find_live_header(this.view, table);
        if (header === null) {
          continue;
        }

        add_checkboxes(table, (row_index, cell_index, token_index, old_token) => {
          const fresh_header = find_live_header(this.view, table);
          if (fresh_header === null) {
            return;
          }

          const row_offset = row_index === 0 ? 0 : row_index + 1;
          const line_number = fresh_header + row_offset + 1;
          if (line_number > this.view.state.doc.lines) {
            return;
          }

          const line = this.view.state.doc.line(line_number);
          const change = get_token_change(line.text, cell_index, token_index, old_token);
          if (change) {
            this.view.dispatch({ changes: { from: line.from + change.from, to: line.from + change.to, insert: change.insert } });
          }
        });
      }
    } finally {
      this.observer.observe(this.view.contentDOM, { childList: true, subtree: true, characterData: true });
    }
  }


  private restore(): void {
    this.observer.disconnect();
    const controls = this.view.contentDOM.querySelectorAll<HTMLInputElement>(".md-table-checkboxes-input");
    for (const control of controls) {
      control.replaceWith(control.dataset.token ?? "");
    }
    this.observer.observe(this.view.contentDOM, { childList: true, subtree: true, characterData: true });
  }
}



export default class TableCheckboxesPlugin extends Plugin {
  onload(): void {
    if (Platform.isMobile) {
      this.enable_mobile_task_button();
    }
    this.register_table_menu();
    this.registerEditorExtension(ViewPlugin.fromClass(LiveTableView));
    this.registerMarkdownPostProcessor((element, context) => {
      if (element.closest(".markdown-source-view")) {
        return;
      }

      const tables = element.querySelectorAll<HTMLTableElement>("table");
      for (let table_index = 0; table_index < tables.length; table_index++) {
        process_reading(tables[table_index], table_index, context, this);
      }
    });
  }


  private enable_mobile_task_button(): void {
    const app = this.app as App & { commands?: { findCommand(id: string): Command | undefined } };
    const command = app.commands?.findCommand("editor:toggle-checklist-status");
    if (!command) {
      return;
    }

    const original = Object.getOwnPropertyDescriptor(command, "editorCheckCallback")?.value as Command["editorCheckCallback"];
    if (!original) {
      return;
    }

    // The mobile toolbar uses this command, which is disabled inside table cells.
    const patched: NonNullable<Command["editorCheckCallback"]> = (checking, editor, info) => {
      const cell = find_editor_cell(editor);
      if (!cell) {
        return original.call(command, checking, editor, info);
      }

      if (!checking) {
        insert_task_list(cell);
      }

      return true;
    };

    command.editorCheckCallback = patched;
    this.register(() => {
      if (command.editorCheckCallback === patched) {
        command.editorCheckCallback = original;
      }
    });
  }


  private register_table_menu(): void {
    let active = true;
    let pending_cell: HTMLTableCellElement | null = null;
    let pending_time = 0;
    const changed_menus = new WeakSet<Menu>();
    const original_mouse = Object.getOwnPropertyDescriptor(Menu.prototype, "showAtMouseEvent")?.value as Menu["showAtMouseEvent"];
    const original_position = Object.getOwnPropertyDescriptor(Menu.prototype, "showAtPosition")?.value as Menu["showAtPosition"];

    this.registerDomEvent(this.app.workspace.containerEl, "contextmenu", (event) => {
      const target = event.target;
      const cell = (target as Element | null)?.closest?.<HTMLTableCellElement>(TABLE_CELL_SELECTOR) ?? null;
      pending_cell = cell;
      pending_time = Date.now();
    }, true);

    const prepare_menu = (menu: Menu) => {
      if (!active || changed_menus.has(menu) || !pending_cell || Date.now() - pending_time > 1000) {
        return;
      }

      if (enable_task_menu(menu, pending_cell)) {
        changed_menus.add(menu);
        pending_cell = null;
      }
    };

    const patched_mouse: Menu["showAtMouseEvent"] = function (this: Menu, event) {
      prepare_menu(this);

      return original_mouse.call(this, event);
    };
    const patched_position: Menu["showAtPosition"] = function (this: Menu, position, doc) {
      prepare_menu(this);

      return original_position.call(this, position, doc);
    };
    Menu.prototype.showAtMouseEvent = patched_mouse;
    Menu.prototype.showAtPosition = patched_position;

    this.register(() => {
      active = false;
      if (Object.getOwnPropertyDescriptor(Menu.prototype, "showAtMouseEvent")?.value === patched_mouse) {
        Menu.prototype.showAtMouseEvent = original_mouse;
      }
      if (Object.getOwnPropertyDescriptor(Menu.prototype, "showAtPosition")?.value === patched_position) {
        Menu.prototype.showAtPosition = original_position;
      }
    });
  }
}
