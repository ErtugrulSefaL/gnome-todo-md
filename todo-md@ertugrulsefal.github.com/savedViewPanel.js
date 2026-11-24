import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {CheckBox} from 'resource:///org/gnome/shell/ui/checkBox.js';

import {setVerticalOrientation} from './compat.js';
import {deleteSavedView, readSavedViews, saveSavedView, SAVED_VIEW_DEFAULTS} from './savedViews.js';

const FILTERS = [
    ['repeat', 'Repeat filter', 'Repeat', [
        ['any', 'Any'], ['daily', 'Every day'], ['repeating', 'Repeating'],
        ['non-repeating', 'Does not repeat'],
    ]],
    ['star', 'Star filter', 'Star', [
        ['any', 'Any'], ['starred', 'Starred'], ['unstarred', 'Unstarred'],
    ]],
    ['completion', 'Completion filter', 'Completion', [
        ['any', 'Any'], ['open', 'Open'], ['completed', 'Completed'],
    ]],
    ['sort', 'Sort order', 'Sort', [
        ['file', 'File order'], ['due-asc', 'Due date ascending'], ['due-desc', 'Due date descending'],
    ]],
];

function column(styleClass) {
    const box = new St.BoxLayout({style_class: styleClass, x_expand: true});
    setVerticalOrientation(box, Clutter.Orientation.VERTICAL);
    return box;
}

function makeViewPanelButton(label, activate, accessibleName = label) {
    const actor = new St.Button({
        label,
        accessible_name: accessibleName,
        can_focus: true,
        x_align: Clutter.ActorAlign.START,
        style_class: 'button todo-editor-button',
    });
    actor.connect('clicked', activate);
    return actor;
}

export class SavedViewPanel {
    constructor(ext) {
        this._ext = ext;
        this.actor = null;
    }

    close() {
        if (this._focusSignal) {
            global.stage.disconnect(this._focusSignal);
            this._focusSignal = 0;
        }
        this.actor?.destroy();
        this.actor = null;
        this._firstFocus = null;
        this._entry = null;
        this._error = null;
        this._choices = null;
        this._categoryTrigger = null;
        this._categoryChoices = null;
        this._categoryNames = undefined;
        this._draft = null;
        this._base = null;
        this._manager = null;
        this._managerRows = null;
        this._managerList = null;
    }

    _viewById(id) {
        return readSavedViews(this._ext._settings).find(view => view.id === id);
    }

    toggleActions() {
        const wasOpen = this.actor !== null;
        this._ext._closeInteractions();
        if (wasOpen) {
            this._cancel();
            return;
        }
        this.actor = column('todo-view-panel');
        this._firstFocus = makeViewPanelButton('New view…', () => this._openEditor());
        this.actor.add_child(this._firstFocus);
        this._manager = column('todo-view-options');
        this._managerRows = new Map();
        this.actor.add_child(this._manager);
        this._ext._menu.refreshTodoMenu();
    }

    _updateManager(views) {
        const list = JSON.stringify(views.map(({id, name}) => [id, name]));
        if (list === this._managerList) {
            return;
        }
        this._managerList = list;
        const focused = global.stage.get_key_focus();
        let focusId;
        let focusAction;
        for (const [id, actions] of this._managerRows) {
            const index = actions.indexOf(focused);
            if (index !== -1) {
                focusId = id;
                focusAction = index;
                break;
            }
        }
        this._manager.destroy_all_children();
        this._managerRows.clear();
        for (const {id, name} of views) {
            const row = new St.BoxLayout({style_class: 'todo-editor-actions'});
            const label = new St.Label({
                text: name,
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            label.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
            const edit = makeViewPanelButton('Edit', () => {
                const current = this._viewById(id);
                if (current) {
                    this._openEditor(current);
                }
            }, `Edit view: ${name}`);
            const remove = makeViewPanelButton('Delete', () => {
                const current = this._viewById(id);
                if (current) {
                    this._confirmDelete(current);
                }
            }, `Delete view: ${name}`);
            row.add_child(label);
            row.add_child(edit);
            row.add_child(remove);
            this._manager.add_child(row);
            this._managerRows.set(id, [edit, remove]);
        }
        if (focusId !== undefined) {
            (this._managerRows.get(focusId)?.[focusAction] ?? this._firstFocus).grab_key_focus();
        }
    }

    _cancel() {
        this.close();
        this._ext._menu.refreshTodoMenu();
        this._ext._tabBar.viewsButton.grab_key_focus();
    }

    _openEditor(view = null) {
        this.close();
        this.actor = column('todo-view-panel');
        this._base = view;
        this._draft = {...(view ?? SAVED_VIEW_DEFAULTS)};
        this._entry = new St.Entry({
            text: view?.name ?? '',
            hint_text: 'View name',
            accessible_name: 'View name',
            style_class: 'todo-edit-entry',
            x_expand: true,
        });
        this._entry.connect('key-release-event', (_entry, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Return) {
                return Clutter.EVENT_PROPAGATE;
            }
            this._save();
            return Clutter.EVENT_STOP;
        });
        this.actor.add_child(this._entry);
        this._firstFocus = this._entry;
        this._choices = [];
        [this._categoryTrigger, this._categoryChoices] = this._makeGroup('Categories');
        for (const [field, title, context, options] of FILTERS) {
            this._addFilter(field, title, context, options);
        }
        const stars = new CheckBox('Starred first');
        stars.accessible_name = 'Starred first';
        stars.set_checked(this._draft.starredFirst);
        stars.connect('clicked', () => {
            this._draft.starredFirst = !this._draft.starredFirst;
            stars.set_checked(this._draft.starredFirst);
        });
        this.actor.add_child(stars);
        this._addActions('Save view', () => this._save());
        this._ext._menu.refreshTodoMenu();
    }

    _makeGroup(label) {
        const choices = column('todo-view-options');
        choices.hide();
        this._choices.push(choices);
        const trigger = makeViewPanelButton(label, () => {
            const expand = !choices.visible;
            for (const group of this._choices) {
                group.visible = expand && group === choices;
            }
        });
        this.actor.add_child(trigger);
        this.actor.add_child(choices);
        return [trigger, choices];
    }

    _addFilter(field, title, context, options) {
        const [trigger, choices] = this._makeGroup(title);
        const showValue = value => {
            const label = options.find(([id]) => id === value)[1];
            trigger.set_label(`${title} · ${label}`);
            trigger.accessible_name = `${title}: ${label}`;
        };
        const buttons = options.map(([value, label]) => {
            const choice = makeViewPanelButton(label, () => {
                this._draft[field] = value;
                showValue(value);
                for (const [id, actor] of buttons) {
                    actor.set_checked(id === value);
                }
                choices.hide();
                trigger.grab_key_focus();
            }, `${context}: ${label}`);
            choice.set_toggle_mode(true);
            choice.set_checked(this._draft[field] === value);
            choices.add_child(choice);
            return [value, choice];
        });
        showValue(this._draft[field]);
    }

    _updateCategoryChoices(names) {
        if (JSON.stringify(this._categoryNames) === JSON.stringify(names)) {
            return;
        }
        this._categoryNames = names;
        const focused = global.stage.get_key_focus();
        const withinChoices = focused && this._categoryChoices.contains(focused);
        const known = new Set(names ?? []);
        const available = new Set([...known, ...this._draft.categories]);
        this._categoryChoices.destroy_all_children();
        for (const name of available) {
            const missing = names !== null && !known.has(name);
            const label = (name || 'Unnamed category') + (missing ? ' (Missing)' : '');
            const choice = new CheckBox(label);
            choice.accessible_name = `Category: ${label}`;
            choice.set_checked(this._draft.categories.includes(name));
            choice.connect('clicked', () => {
                const selected = this._draft.categories.includes(name);
                this._draft.categories = selected
                    ? this._draft.categories.filter(category => category !== name)
                    : [...this._draft.categories, name];
                choice.set_checked(!selected);
                this._updateCategorySummary();
            });
            this._categoryChoices.add_child(choice);
        }
        if (available.size === 0) {
            this._categoryChoices.add_child(new St.Label({text: 'No categories available'}));
        }
        this._updateCategorySummary();
        if (withinChoices) {
            this._categoryTrigger.grab_key_focus();
        }
    }

    _updateCategorySummary() {
        const {categories} = this._draft;
        const missing = this._categoryNames === null ? 0
            : categories.filter(name => !this._categoryNames.includes(name)).length;
        const label = categories.length === 0 ? 'Any' : `${categories.length} selected`;
        const summary = missing ? `${label}, ${missing} missing` : label;
        this._categoryTrigger.set_label(`Categories · ${summary}`);
        this._categoryTrigger.accessible_name = `Categories: ${summary}`;
    }

    _addActions(label, activate) {
        this._error = new St.Label({style_class: 'todo-editor-message'});
        this._error.clutter_text.set_line_wrap(true);
        this._error.hide();
        this.actor.add_child(this._error);
        const actions = new St.BoxLayout({style_class: 'todo-editor-actions'});
        const cancel = makeViewPanelButton('Cancel', () => this._cancel());
        actions.add_child(makeViewPanelButton(label, activate));
        actions.add_child(cancel);
        this.actor.add_child(actions);
        return cancel;
    }

    _showError(text) {
        this._error.set_text(text);
        this._error.show();
    }

    _save() {
        if (this._base && JSON.stringify(this._base) !== JSON.stringify(this._viewById(this._base.id))) {
            this._showError('This view changed. Reopen the editor and try again.');
            return;
        }
        const {view, error} = saveSavedView(this._ext._settings,
            {...this._draft, name: this._entry.get_text()});
        if (error) {
            this._showError(error);
            return;
        }
        if (!this._base || view.id === this._ext._activeViewId) {
            this._ext._menu.switchToSavedView(view.id);
        } else {
            this._cancel();
        }
    }

    _confirmDelete(view) {
        this.close();
        this.actor = column('todo-view-panel');
        const prompt = new St.Label({text: `Delete “${view.name}”?`});
        prompt.clutter_text.set_line_wrap(true);
        this.actor.add_child(prompt);
        this._firstFocus = this._addActions('Delete view', () => {
            if (this._viewById(view.id)?.name !== view.name) {
                this._showError('This view changed. Reopen the manager and try again.');
                return;
            }
            const wasActive = view.id === this._ext._activeViewId;
            if (!deleteSavedView(this._ext._settings, view.id)) {
                this._showError('Could not delete the view.');
                return;
            }
            if (wasActive) {
                this._ext._menu.switchTo(null, true);
            } else {
                this._cancel();
            }
        });
        this._ext._menu.refreshTodoMenu();
    }

    show(content, scroll, categories, views) {
        if (this._manager) {
            this._updateManager(views);
        }
        if (this._draft) {
            this._updateCategoryChoices(categories);
        }
        if (!this.actor.get_parent()) {
            content.box.add_child(this.actor);
            scroll.vadjustment.value = scroll.vadjustment.lower;
            this._firstFocus.grab_key_focus();
            this._focusSignal = global.stage.connect('notify::key-focus', () => {
                const focused = global.stage.get_key_focus();
                if (!focused || !this.actor.contains(focused)) {
                    return;
                }
                const adjustment = scroll.vadjustment;
                let top = 0;
                for (let actor = focused; actor !== scroll; actor = actor.get_parent()) {
                    top += actor.get_allocation_box().y1;
                }
                const bottom = top + focused.get_height();
                if (top < adjustment.value) {
                    adjustment.value = top;
                } else if (bottom > adjustment.value + adjustment.page_size) {
                    adjustment.value = bottom - adjustment.page_size;
                }
            });
        }
    }
}
