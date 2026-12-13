import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {CheckBox} from 'resource:///org/gnome/shell/ui/checkBox.js';

import {formChoice, formColumn, formField} from './panelForm.js';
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

function makeFilterOption(label, accessibleName, selected, activate) {
    const row = new St.BoxLayout({x_expand: true, style_class: 'todo-form-choice-content'});
    row.add_child(new St.Label({text: label, x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
    const mark = new St.Icon({icon_name: 'object-select-symbolic', visible: selected,
        y_align: Clutter.ActorAlign.CENTER, style_class: 'todo-filter-option-mark'});
    row.add_child(mark);
    const button = new St.Button({
        child: row,
        accessible_name: accessibleName,
        can_focus: true,
        x_expand: true,
        toggle_mode: true,
        checked: selected,
        style_class: 'button todo-form-choice todo-filter-option',
    });
    button.connect('clicked', activate);
    return {
        button,
        setSelected(value) {
            button.set_checked(value);
            mark.visible = value;
        },
    };
}

export class SavedViewPanel {
    constructor(ext) {
        this._ext = ext;
        this.actor = null;
    }

    _viewById(id) {
        return readSavedViews(this._ext._settings).find(view => view.id === id);
    }

    open(id = null) {
        if (this._ext._management.actor) {
            return;
        }
        const view = id === null ? null : this._viewById(id);
        if (id !== null && !view) {
            return;
        }
        this.actor = formColumn();
        this.actor.connect('destroy', () => {
            this.actor = null;
            this._entry = null;
            this._categoryTrigger = null;
            this._setCategorySummary = null;
            this._categoryChoices = null;
            this._categoryNames = undefined;
            this._choices = null;
            this._draft = null;
            this._base = null;
        });
        this._base = view;
        this._draft = {...(view ?? SAVED_VIEW_DEFAULTS)};
        this._entry = new St.Entry({
            text: view?.name ?? '',
            hint_text: 'Filter name',
            accessible_name: 'Filter name',
            style_class: 'todo-edit-entry',
            x_expand: true,
        });
        this.actor.add_child(formField('Name', this._entry));
        const matching = formColumn('todo-form-group');
        const ordering = formColumn('todo-form-group');
        this.actor.add_child(formField('Match tasks', matching));
        this.actor.add_child(formField('Sort results', ordering));
        this._choices = [];
        [this._categoryTrigger, this._categoryChoices, this._setCategorySummary] =
            this._makeGroup(matching, 'Categories');
        for (const [field, title, context, options] of FILTERS) {
            this._addFilter(field === 'sort' ? ordering : matching, field, title, context, options);
        }
        const stars = new CheckBox('Starred first');
        stars.accessible_name = 'Starred first';
        stars.set_checked(this._draft.starredFirst);
        stars.connect('clicked', () => {
            this._draft.starredFirst = !this._draft.starredFirst;
            stars.set_checked(this._draft.starredFirst);
        });
        stars.add_style_class_name('todo-form-check');
        ordering.add_child(stars);
        this.updateCategories(this._ext._menu.categoryNames());
        this._ext._management.open({
            title: view ? `Edit filter · ${view.name}` : 'New filter',
            form: this.actor,
            entry: this._entry,
            origin: view ? 'filter-action' : 'filter-create',
            target: view ? {filter: view.id} : null,
            isDirty: () => this._entry.get_text() !== (view?.name ?? '')
                || JSON.stringify(this._draft) !== JSON.stringify(view ?? SAVED_VIEW_DEFAULTS),
            save: () => this._save(),
            remove: view ? () => this._remove() : null,
            prompt: view ? `Delete “${view.name}”?` : null,
        });
    }

    _makeGroup(section, label) {
        const choices = formColumn('todo-view-options');
        choices.hide();
        this._choices.push(choices);
        const {button, setValue} = formChoice(label, () => {
            const expand = !choices.visible;
            for (const group of this._choices) {
                group.visible = expand && group === choices;
            }
        });
        section.add_child(button);
        section.add_child(choices);
        return [button, choices, setValue];
    }

    _addFilter(section, field, title, context, options) {
        const [trigger, choices, setValue] = this._makeGroup(section, title);
        const showValue = value => setValue(options.find(([id]) => id === value)[1]);
        const buttons = options.map(([value, label]) => {
            const choice = makeFilterOption(label, `${context}: ${label}`, this._draft[field] === value, () => {
                this._draft[field] = value;
                showValue(value);
                for (const [id, option] of buttons) {
                    option.setSelected(id === value);
                }
                choices.hide();
                trigger.grab_key_focus();
            });
            choices.add_child(choice.button);
            return [value, choice];
        });
        showValue(this._draft[field]);
    }

    updateCategories(names) {
        if (!this.actor || JSON.stringify(this._categoryNames) === JSON.stringify(names)) {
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
        this._categoryChoices.add_child(new St.Widget({
            style_class: 'todo-filter-category-divider',
            reactive: false,
            can_focus: false,
            x_expand: true,
        }));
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
        this._setCategorySummary(summary);
    }

    _baseChanged() {
        return this._base &&
            JSON.stringify(this._base) !== JSON.stringify(this._viewById(this._base.id));
    }

    _save() {
        if (this._baseChanged()) {
            return {error: 'This filter changed. Reopen the editor and try again.'};
        }
        const {view, error} = saveSavedView(this._ext._settings,
            {...this._draft, name: this._entry.get_text()});
        return error ? {error}
            : {returnTo: {category: null, filter: view.id, focus: this._base ? 'filter-action' : 'selection'}};
    }

    _remove() {
        if (this._baseChanged()) {
            return {error: 'This filter changed. Reopen the editor and try again.'};
        }
        if (!deleteSavedView(this._ext._settings, this._base.id)) {
            return {error: 'Could not delete the filter.'};
        }
        return {returnTo: {category: null, filter: null, focus: 'selection'}};
    }
}
