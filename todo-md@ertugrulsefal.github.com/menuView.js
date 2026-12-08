import St from 'gi://St';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import * as Storage from './storage.js';
import {Sidebar, makeIconButton} from './sidebar.js';
import {setVerticalOrientation} from './compat.js';
import {readSavedViews, selectSavedViewTasks} from './savedViews.js';

// The popup menu: the header, side navigation and task rows.
export class MenuView {
    constructor(ext, onPreferences) {
        this._ext = ext;
        this._onPreferences = onPreferences;
    }

    _beginAdd() {
        if (this._ext._activeCategory !== null) {
            this._ext._tasks.toggleAdd(this._ext._activeCategory);
            return;
        }
        const opening = !this._ext._choosingAddCategory && this._ext._addingCategory === null;
        this._ext._closeInteractions();
        this._ext._choosingAddCategory = opening;
        this.refreshTodoMenu();
    }

    _showAddControls(sections, todo) {
        const {_addingCategory: categoryName, _choosingAddCategory: choosing} = this._ext;
        if (!choosing && categoryName === null) {
            return;
        }
        const section = this._ext._contentSection;
        this._ext._scrollWrapper.vadjustment.value = this._ext._scrollWrapper.vadjustment.lower;
        if (!choosing) {
            const addRow = this._ext._rowFactory.makeAddRow(categoryName, todo);
            section.addMenuItem(addRow.row);
            addRow.entry.grab_key_focus();
            return;
        }
        const row = new PopupMenu.PopupBaseMenuItem({activate: false, can_focus: false});
        const choices = new St.BoxLayout({x_expand: true});
        setVerticalOrientation(choices, Clutter.Orientation.VERTICAL);
        choices.add_child(new St.Label({text: 'Choose category'}));
        let first = null;
        for (const {name} of sections) {
            const label = name || 'Unnamed category';
            const choice = new St.Button({
                style_class: 'todo-sidebar-choice button',
                accessible_name: `Add to ${label}`,
                can_focus: true,
            });
            const title = new St.Label({text: label});
            title.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
            choice.set_child(title);
            choice.connect('clicked', () => this._ext._tasks.toggleAdd(name));
            choices.add_child(choice);
            first ??= choice;
        }
        row.add_child(choices);
        section.addMenuItem(row);
        first?.grab_key_focus();
    }

    _makeLayout(menu) {
        this._ext._contentSection = new PopupMenu.PopupMenuSection();
        this._ext._scrollWrapper = new St.ScrollView({
            style_class: 'todo-scroll',
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            hscrollbar_policy: St.PolicyType.NEVER,
            clip_to_allocation: true,
            x_expand: true,
        });
        this._ext._scrollWrapper.add_child(this._ext._contentSection.actor);
        const sidebar = new Sidebar({
            onNewCategory: () => this._ext._management.requestChange(() =>
                this._ext._panel.open(null, 'category-create')),
            onNewFilter: () => this._ext._management.requestChange(() =>
                this._ext._savedViewPanel.open()),
            onVisibility: showTasks => {
                this._taskArea.visible = showTasks;
                this._addButton.visible = showTasks;
            },
            drag: {
                onBegin: (name, index) => this._ext._dnd.onCategoryDragBegin(name, index),
                onEnd: () => this._ext._dnd.onDragEnd(),
                onDrop: () => this._ext._dnd.onCategoryDrop(),
            },
        });
        this._ext._sidebar = sidebar;
        this.header = new St.BoxLayout({style_class: 'todo-menu-header', x_expand: true});
        this.header.add_child(sidebar.toggleButton);
        this._title = new St.Label({style_class: 'todo-menu-title', x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        this._title.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
        this.header.add_child(this._title);
        this._progressTrack = new St.BoxLayout({
            style_class: 'todo-progress-track', y_align: Clutter.ActorAlign.CENTER,
        });
        this.progressFill = new St.Widget({style_class: 'todo-progress-fill'});
        this._progressTrack.add_child(this.progressFill);
        this.header.add_child(this._progressTrack);
        this.progressCount = new St.Label({
            style_class: 'todo-progress-count',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.header.add_child(this.progressCount);
        this._addButton = new St.Button({
            label: '+ Add task',
            accessible_name: 'Add task',
            style_class: 'button todo-editor-button',
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._addButton.connect('clicked', () => this._beginAdd());
        this.header.add_child(this._addButton);
        this._preferencesButton = makeIconButton('Extension preferences',
            'preferences-system-symbolic', () => {
                menu.close();
                this._onPreferences();
            });
        this.header.add_child(this._preferencesButton);
        this._body = new St.BoxLayout({style_class: 'todo-menu-body', x_expand: true});
        this._taskArea = new St.Widget({layout_manager: new Clutter.BinLayout(),
            clip_to_allocation: true, x_expand: true});
        this._taskArea.add_child(this._ext._scrollWrapper);
        this._body.add_child(sidebar.bar);
        this._body.add_child(this._taskArea);
        menu.box.add_child(this.header);
        menu.box.add_child(this._body);
    }

    resize() {
        if (!this._body) {
            return;
        }
        const width = this._ext._settings.get_int('menu-width');
        const height = this._ext._settings.get_int('max-menu-height');
        this._ext._indicator.menu.box.set_style(`width: ${width}px; max-width: ${width}px;`);
        this._ext._scrollWrapper.set_style(`max-height: ${height}px;`);
        this._taskArea.set_style(`max-height: ${height}px;`);
        this._ext._sidebar.setSize(width, height);
    }

    _updateHeader(title, tasks, canAdd) {
        this._title.text = title;
        const total = tasks.length;
        const done = tasks.filter(task => task.done).length;
        const color = total === 0 ? 'neutral' : done === total ? 'green'
            : 3 * done < total ? 'red' : 3 * done < 2 * total ? 'orange' : 'yellow';
        this.progressCount.text = `${done}/${total}`;
        this.progressCount.accessible_name = `${done} of ${total} tasks completed`;
        this.progressFill.set_style_class_name(`todo-progress-fill todo-progress-${color}`);
        // A zero-width fill leaves the track exposed; distinguish a zero count from an empty list.
        this._progressTrack.set_style_class_name(total > 0 && done === 0
            ? 'todo-progress-track todo-progress-zero' : 'todo-progress-track');
        this.progressFill.set_width(total ? Math.round(44 * done / total) : 0);
        const editing = this._ext._management.actor !== null;
        this._addButton.set_reactive(canAdd && !editing);
        this._addButton.set_can_focus(canAdd && !editing);
        this._preferencesButton.set_reactive(!editing);
        this._preferencesButton.set_can_focus(!editing);
    }

    // One button filling the row; CSS fixes the row's height.
    makeEmptyStateRow() {
        // Non-reactive so the row does not double the button's hover tint.
        const row = new PopupMenu.PopupBaseMenuItem({
            activate: false,
            can_focus: false,
            reactive: false,
            style_class: 'todo-empty-row',
        });
        row.set_x_expand(true);
        // A Button, not the row: activating a menu item would close the menu.
        const button = new St.Button({
            style_class: 'todo-empty-hint',
            x_expand: true,
            y_expand: true,
            accessible_name: 'Create your first category',
        });
        const box = new St.BoxLayout({
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        setVerticalOrientation(box, Clutter.Orientation.VERTICAL);
        box.add_child(new St.Label({
            text: 'No categories yet',
            style_class: 'todo-empty-title',
            x_align: Clutter.ActorAlign.CENTER,
        }));
        box.add_child(new St.Label({
            text: 'Create your first category',
            style_class: 'todo-empty-link',
            x_align: Clutter.ActorAlign.CENTER,
        }));
        button.set_child(box);
        button.connect('clicked', () => this._ext._panel.open(null, 'category-create'));
        row.add_child(button);
        return row;
    }

    // Shown while the async read runs: the Shell will not open an empty menu.
    makePlaceholderRow(text = 'Loading…') {
        const row = new PopupMenu.PopupBaseMenuItem({
            activate: false,
            can_focus: false,
            reactive: false,
            style_class: 'todo-empty-row',
        });
        row.add_child(new St.Label({
            text,
            style_class: 'todo-empty-title',
            x_align: Clutter.ActorAlign.CENTER,
        }));
        return row;
    }

    categoryNames() {
        const todo = this._ext._file.read();
        if (!todo.ok || this._ext._file.waitingForContent) {
            return null;
        }
        return Storage.parseDocument(todo.raw).categories.map(({name}) => name);
    }

    showManagement(actor) {
        this._ext._closeInteractions();
        this._taskArea.add_child(actor);
        this._ext._sidebar.closeNarrow();
        this.refreshTodoMenu();
    }

    finishManagement({category, filter, focus}) {
        if (category !== undefined) {
            this._ext._activeCategory = category;
            this._ext._activeViewId = filter;
        }
        this.refreshTodoMenu();
        if (focus?.task) {
            const {task, key} = focus;
            const row = this._ext._contentSection.box.get_children().find(actor =>
                actor._todoIndex === task.index && actor._todoRaw === task.raw);
            if (row) {
                row._todoRestoreEditorFocus(key);
            } else {
                this._ext._sidebar.focusSelection();
            }
        } else {
            this._ext._sidebar.restoreManagementFocus(focus);
        }
    }

    switchTo(categoryName) {
        this._ext._closeInteractions();
        this._ext._activeCategory = categoryName;
        this._ext._activeViewId = null;
        // Scroll position is not reset: the persistent wrapper keeps it.
        this.refreshTodoMenu();
        this._ext._sidebar.focusSelection();
    }

    switchToSavedView(id) {
        this._ext._closeInteractions();
        this._ext._activeCategory = null;
        this._ext._activeViewId = id;
        this.refreshTodoMenu();
        this._ext._sidebar.focusSelection();
    }

    refreshTodoMenu() {
        const todo = this._ext._file.read();
        // The monitor compares against this so our own writes do not rebuild.
        this._ext._file.noteShown();
        const doc = Storage.parseDocument(todo.raw);
        const sections = Storage.renderSections(doc);
        const emptyDocument = Storage.hasNoCategories(doc);
        const colors = this._ext._settings.get_value('category-colors').recursiveUnpack();
        const colorsAreAuthoritative = todo.ok && !this._ext._file.pending;
        const prunedColors = colorsAreAuthoritative
            ? Storage.prunedColorsForDocument(colors, doc)
            : colors;
        // The successful write can refresh synchronously before the actors are detached.
        if (colorsAreAuthoritative && prunedColors !== colors) {
            this._ext._settings.set_value('category-colors',
                GLib.Variant.new('a{ss}', prunedColors));
        }

        const views = readSavedViews(this._ext._settings);
        const activeView = views.find(view => view.id === this._ext._activeViewId);
        if (this._ext._activeViewId !== null && !activeView) {
            this._ext._activeViewId = null;
            this._ext._activeCategory = null;
            this._ext._closeInteractions();
        }
        const menu = this._ext._indicator.menu;
        if (!this._body) {
            this._makeLayout(menu);
            this.resize();
        }
        this._ext._management.unlockTaskFocus();
        this._ext._contentSection.removeAll();

        const ALL_TAB = null;
        if (this._ext._activeCategory === undefined) {
            this._ext._activeCategory = ALL_TAB;
        }
        if (this._ext._activeCategory !== ALL_TAB
            && !sections.some(section => section.name === this._ext._activeCategory)) {
            this._ext._activeCategory = ALL_TAB;
        }
        if (this._ext._addingCategory !== null
            && !sections.some(({name}) => name === this._ext._addingCategory)) {
            this._ext._closeInteractions();
        }

        const sidebar = this._ext._sidebar;
        sidebar.setSize(this._ext._settings.get_int('menu-width'),
            this._ext._settings.get_int('max-menu-height'));
        sidebar.refill({
            sections: emptyDocument ? [] : sections,
            colors: prunedColors,
            category: this._ext._activeCategory,
            filters: views,
            filterId: this._ext._activeViewId,
            editing: this._ext._management.target,
            managementOpen: this._ext._management.actor !== null,
            onSelect: name => this._ext._management.requestChange(() => {
                sidebar.closeNarrow();
                this.switchTo(name);
            }),
            onCategoryActions: name => this._ext._management.requestChange(() =>
                this._ext._panel.open(name)),
            onCategoryContext: name => this._ext._management.requestChange(() => {
                this.switchTo(name);
                this._ext._panel.open(name);
            }),
            onFilter: id => this._ext._management.requestChange(() => {
                sidebar.closeNarrow();
                this.switchToSavedView(id);
            }),
            onFilterActions: () => this._ext._management.requestChange(() =>
                this._ext._savedViewPanel.open(this._ext._activeViewId)),
        });
        sidebar.setEmptyState(emptyDocument);

        const contentSection = this._ext._contentSection;
        const visibleSections = emptyDocument ? [] : this._ext._activeCategory === ALL_TAB
            ? sections : sections.filter(section => section.name === this._ext._activeCategory);
        const filteredRows = activeView ? selectSavedViewTasks(sections, activeView) : null;
        this._updateHeader(activeView?.name ?? this._ext._activeCategory ?? 'All tasks',
            filteredRows ? filteredRows.map(({task}) => task)
                : visibleSections.flatMap(({tasks}) => tasks),
            todo.ok && !emptyDocument);
        this._ext._savedViewPanel.updateCategories(todo.ok && !this._ext._file.waitingForContent
            ? doc.categories.map(({name}) => name) : null);

        // A keyboard-move target takes the focus back; consumed here, never left set.
        const focusTarget = this._ext._focusIndex;
        this._ext._focusIndex = -1;
        this._showAddControls(sections, todo);
        if (filteredRows) {
            this._showSavedView(filteredRows, prunedColors, todo, focusTarget);
            this._ext._management.lockTaskFocus();
            return;
        }

        if (emptyDocument) {
            contentSection.addMenuItem(this._ext._file.waitingForContent
                ? this.makePlaceholderRow()
                : this.makeEmptyStateRow());
        }

        let focusRow = null;

        for (const section of visibleSections) {
            const header = new PopupMenu.PopupBaseMenuItem(
                {activate: false, can_focus: false});
            const label = new St.Label({
                text: section.name,
                style_class: 'todo-category-header',
                y_align: Clutter.ActorAlign.CENTER,
            });
            // Fixed ellipsize; a long name must not widen the menu.
            label.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
            const colorCss = Storage.categoryColorCss(section.name, prunedColors);
            const headerStyle
                = `max-width: ${this._ext._settings.get_int('menu-width')}px;`;
            label.set_style(headerStyle + (colorCss || ''));
            label.set_x_expand(true);
            header.add_child(label);

            header.set_x_expand(true);
            contentSection.addMenuItem(header);

            for (const task of section.tasks) {
                const taskRow = this._addTaskRow(task, section.name, prunedColors, todo);
                if (task.index === focusTarget) {
                    focusRow = taskRow;
                }
            }
        }

        if (focusRow) {
            focusRow.grab_key_focus();
        }
        this._ext._management.lockTaskFocus();
    }

    _showSavedView(rows, colors, todo, focusTarget) {
        if (rows.length === 0) {
            const row = this.makePlaceholderRow(this._ext._file.waitingForContent ? 'Loading…'
                : (todo.ok ? 'No matching tasks' : 'Could not read tasks'));
            this._ext._contentSection.addMenuItem(row);
        }
        let focusRow = null;
        for (const {task, categoryName} of rows) {
            const taskRow = this._addTaskRow(task, categoryName, colors, todo, true);
            if (task.index === focusTarget) {
                focusRow = taskRow;
            }
        }
        if (focusRow) {
            focusRow.grab_key_focus();
        } else if (focusTarget !== -1) {
            this._ext._sidebar.focusSelection();
        }
    }

    _addTaskRow(task, categoryName, colors, todo, inSavedView = false) {
        const row = this._ext._rowFactory.makeTaskRow(task, categoryName, colors, todo, inSavedView);
        row.set_x_expand(true);
        this._ext._contentSection.addMenuItem(row);
        return row;
    }
}
