import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import Atk from 'gi://Atk';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';

import * as Storage from './storage.js';
import {setVerticalOrientation} from './compat.js';
import {makeReminderInputs} from './reminderEditor.js';
import {getTaskReminderSummary} from './reminders.js';
import {getTaskRepeatSummary} from './repeat.js';
import {makeRepeatInputs} from './repeatEditor.js';

const TAG_LABELS = {
    start: 'Start date',
    due: 'Due date',
    notify: 'Reminders',
    repeat: 'Repeat',
};

function dateLabel(task, key) {
    const {status, date, time} = key === 'start'
        ? Storage.getTaskStart(task.raw)
        : Storage.getTaskDue(task.raw);
    if (status === 'absent') {
        return null;
    }
    if (status === 'invalid') {
        return `Invalid ${TAG_LABELS[key].toLowerCase()}`;
    }
    if (status === 'duplicate') {
        return `Multiple ${key} tags`;
    }
    if (key === 'start') {
        const due = Storage.getTaskDue(task.raw);
        return due.status === 'valid' && date > due.date
            ? `Start is after due date · ${date}` : `Starts ${date}`;
    }
    const display = time ? `${date} at ${time}` : date;
    if (task.done) {
        return `Due ${display}`;
    }

    // Compare calendar dates as UTC midnights so DST does not change the day count.
    const todayDay = Date.parse(`${Storage.localDateString()}T00:00:00Z`);
    const days = (Date.parse(`${date}T00:00:00Z`) - todayDay) / 86_400_000;
    if (days < 0) {
        return `Overdue · ${display}`;
    }
    if (days === 0) {
        return `Due today · ${display}`;
    }
    if (days === 1) {
        return `Due tomorrow · ${display}`;
    }
    return days <= 7 ? `Due in ${days} days · ${display}` : `Due ${display}`;
}

function onEntryReturn(entry, callback) {
    entry.connect('key-release-event', (_entry, event) => {
        if (event.get_key_symbol() === Clutter.KEY_Return) {
            callback();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    });
}

function editorButton(label, callback, accessibleName = label) {
    const button = new St.Button({
        label,
        accessible_name: accessibleName,
        can_focus: true,
        style_class: 'button todo-editor-button',
    });
    button.connect('clicked', callback);
    return button;
}

// Cap an actor's width to the `menu-width` setting (also used by extension.js).
export function capWidth(actor, menuWidth) {
    actor.set_style(`max-width: ${menuWidth}px;`);
}

// Row builders: task rows, inline add/edit entries.
// Callbacks are injected; this module keeps no extension state.
export class RowFactory {
    constructor({menuWidth, onToggle, onToggleStar, onEdit, onEditTag, onDelete, onMove, onDragBegin,
        onDragEnd, onDrop, onAddTask}) {
        this._menuWidth = menuWidth;
        this._onToggle = onToggle;
        this._onToggleStar = onToggleStar;
        this._onEdit = onEdit;
        this._onEditTag = onEditTag;
        this._onDelete = onDelete;
        this._onMove = onMove;
        this._onDragBegin = onDragBegin;
        this._onDragEnd = onDragEnd;
        this._onDrop = onDrop;
        this._onAddTask = onAddTask;
    }

    // The drag handle is an St.Button: it consumes press/release, so a click on
    // it never reaches the row's activate.
    makeTaskRow(task, categoryName, colors, snapshot, inSavedView = false) {
        const index = task.index;
        const row = new PopupMenu.PopupBaseMenuItem();
        // The Shell hands back actors during a drag, so the row carries its identity.
        row._todoIndex = index;
        row._todoCategory = categoryName;
        row._todoRaw = task.raw;
        const details = [
            ['start', dateLabel(task, 'start')],
            ['due', dateLabel(task, 'due')],
            ['notify', getTaskReminderSummary(task.raw)],
            ['repeat', getTaskRepeatSummary(task.raw)],
        ].filter(([, text]) => text !== null);
        const categoryHint = inSavedView ? `Category: ${categoryName || 'Unnamed category'}` : '';
        const {lines, firstLine, buttons} = this.makeTagLines(row, details, task, snapshot, categoryHint);
        const label = new St.Label({
            text: task.text,
            style_class: task.done ? 'todo-text todo-done' : 'todo-text',
            // The row's icon buttons are taller than the text.
            y_align: Clutter.ActorAlign.CENTER,
        });
        // Truncate rather than widen the menu.
        this.capWidth(label);
        label.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);

        // PopupBaseMenuItem has no checkAccessibleState (that is on
        // PopupSwitchMenuItem), so CHECKED is set here; the row is rebuilt on
        // every refresh, so this cannot go stale.
        row.accessible_role = Atk.Role.CHECK_MENU_ITEM;
        row.label_actor = label;
        if (task.done) {
            row.add_accessible_state(Atk.StateType.CHECKED);
        }
        // Fixed-size checkbox area: checking a task must not widen the row.
        const hexColor = Storage.categoryColorHex(categoryName, colors);
        const checkBox = new St.Bin({
            style_class: task.done ? 'todo-check todo-check-done' : 'todo-check',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        if (task.done) {
            checkBox.set_child(new St.Icon({
                icon_name: 'object-select-symbolic',
                style_class: 'todo-check-icon',
            }));
        }
        if (task.done && hexColor) {
            checkBox.set_style(
                `background-color: ${hexColor}; border-color: transparent;`);
        }
        firstLine.add_child(checkBox);

        if (task.done) {
            // Actor opacity, not CSS: St.Label does not honour CSS opacity. 0.6 * 255.
            label.opacity = 153;
        }

        const actions = new St.BoxLayout({style_class: 'todo-editor-actions',
            x_align: Clutter.ActorAlign.END, visible: false});
        const confirmation = new St.BoxLayout({style_class: 'todo-editor-actions',
            x_align: Clutter.ActorAlign.END, visible: false});
        const overflow = new St.Button({
            style_class: 'todo-icon-button button',
            accessible_name: 'Task actions',
            can_focus: true,
            child: new St.Icon({
                icon_name: 'view-more-symbolic',
                style_class: 'system-status-icon todo-more-icon',
            }),
        });
        const confirmDelete = editorButton('Delete', () => this._onDelete(index, snapshot),
            'Confirm delete task');
        const cancelDelete = editorButton('Cancel', () => {
            confirmation.hide();
            actions.show();
            delBtn.grab_key_focus();
        }, 'Cancel task deletion');
        confirmation.add_child(confirmDelete);
        confirmation.add_child(cancelDelete);
        overflow.connect('clicked', () => {
            const opening = !actions.visible && !confirmation.visible;
            confirmation.hide();
            actions.visible = opening;
            (opening ? editBtn : overflow).grab_key_focus();
        });
        const delBtn = new St.Button({
            style_class: 'todo-icon-button button',
            accessible_name: 'Delete task',
            can_focus: true,
            child: new St.Icon({
                icon_name: 'user-trash-symbolic',
                style_class: 'system-status-icon',
            }),
        });
        delBtn.connect('clicked', () => {
            actions.hide();
            confirmation.show();
            cancelDelete.grab_key_focus();
        });

        const editBtn = new St.Button({
            style_class: 'todo-icon-button button',
            accessible_name: 'Edit task',
            can_focus: true,
            child: new St.Icon({
                icon_name: 'document-edit-symbolic',
                style_class: 'system-status-icon',
            }),
        });
        editBtn.connect('clicked', () => {
            this._onEdit(task, snapshot);
        });

        // x_expand (not GTK's hexpand) so the buttons pin right.
        label.set_x_expand(true);
        label.set_x_align(Clutter.ActorAlign.START);
        firstLine.add_child(label);
        const star = this.makeStarButton(task, snapshot);
        firstLine.add_child(star);
        firstLine.add_child(overflow);
        actions.add_child(editBtn);
        actions.add_child(delBtn);
        const actionButtons = [editBtn, delBtn];
        if (!inSavedView) {
            actionButtons.push(this._enableReorder(row, actions, index, categoryName, snapshot));
        }
        lines.add_child(actions);
        lines.add_child(confirmation);

        this._connectTaskFocus(row, [...buttons, star, overflow, ...actionButtons, confirmDelete, cancelDelete]);
        row._todoRestoreEditorFocus = key => {
            const position = details.findIndex(([tag]) => key === tag);
            (buttons[position] ?? overflow).grab_key_focus();
        };

        row.connect('activate', () => {
            this._onToggle(index, snapshot);
        });
        return row;
    }

    _enableReorder(row, actions, index, categoryName, snapshot) {
        const handle = new St.Button({
            style_class: 'todo-icon-button todo-drag-handle button',
            accessible_name: 'Reorder task',
            x_align: Clutter.ActorAlign.END,
            child: new St.Icon({
                icon_name: 'list-drag-handle-symbolic',
                style_class: 'system-status-icon',
            }),
        });
        handle._delegate = {
            getDragActor: () => new Clutter.Clone({source: row}),
            getDragActorSource: () => row,
        };
        const draggable = DND.makeDraggable(handle);
        draggable.connect('drag-begin', () => this._onDragBegin(index, categoryName, snapshot));
        draggable.connect('drag-end', () => this._onDragEnd());
        actions.add_child(handle);

        // true lets the Shell finish the drag (destroy the drag actor, pop the
        // modal grab, emit drag-end); false snaps the row back.
        row.acceptDrop = () => this._onDrop(index, categoryName) === true;

        // Alt+↑/↓; the row's own handler ignores modified presses, so they reach us.
        row.connect('key-press-event', (_actor, event) => {
            if ((event.get_state() & Clutter.ModifierType.MOD1_MASK) === 0) {
                return Clutter.EVENT_PROPAGATE;
            }
            const symbol = event.get_key_symbol();
            if (symbol !== Clutter.KEY_Up && symbol !== Clutter.KEY_Down) {
                return Clutter.EVENT_PROPAGATE;
            }
            this._onMove(index, categoryName,
                symbol === Clutter.KEY_Up ? 'up' : 'down', snapshot);
            return Clutter.EVENT_STOP;
        });
        return handle;
    }

    makeTagLines(row, details, task, snapshot, categoryHint) {
        const lines = new St.BoxLayout({x_expand: true, style_class: 'todo-task-details'});
        setVerticalOrientation(lines, Clutter.Orientation.VERTICAL);
        const firstLine = new St.BoxLayout({style_class: 'todo-task-first-line'});
        lines.add_child(firstLine);
        const buttons = details.map(([key, text]) => {
            const detail = this.makeEditorLabel(text);
            const button = new St.Button({
                child: detail,
                style_class: `todo-task-tag todo-tag-${key}`,
                x_align: Clutter.ActorAlign.START,
                can_focus: true,
                accessible_name: `Edit ${TAG_LABELS[key].toLowerCase()}: ${text}`,
            });
            button.connect('clicked', () => this._onEditTag(task, snapshot, key));
            return button;
        });
        for (const button of buttons) {
            lines.add_child(button);
        }
        if (categoryHint) {
            lines.add_child(this.makeEditorLabel(categoryHint, 'todo-view-row-category'));
        }
        row.add_child(lines);
        // Atk.Action exposes a different set_description on some row accessibles.
        Atk.Object.prototype.set_description.call(row.get_accessible(), [
            ...details.map(([, text]) => text), categoryHint,
        ].filter(Boolean).join('. '));
        return {lines, firstLine, buttons};
    }

    _connectTaskFocus(row, buttons) {
        // St skips the children of a widget that is itself focusable.
        const modifiers = Clutter.ModifierType.MODIFIER_MASK
            & ~(Clutter.ModifierType.LOCK_MASK | Clutter.ModifierType.MOD2_MASK);
        row.connect('key-press-event', (_actor, event) => {
            if (row.has_key_focus() && event.get_key_symbol() === Clutter.KEY_Tab
                && (event.get_state() & modifiers) === 0) {
                buttons[0].grab_key_focus();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        for (const [index, button] of buttons.entries()) {
            button.connect('key-press-event', (_actor, event) => {
                const key = event.get_key_symbol();
                const state = event.get_state() & modifiers;
                const backwards = (key === Clutter.KEY_Tab && state === Clutter.ModifierType.SHIFT_MASK)
                    || (key === Clutter.KEY_ISO_Left_Tab
                        && (state === 0 || state === Clutter.ModifierType.SHIFT_MASK));
                if (backwards) {
                    (buttons.slice(0, index).findLast(actor => actor.mapped) ?? row).grab_key_focus();
                    return Clutter.EVENT_STOP;
                }
                const next = buttons.slice(index + 1).find(actor => actor.mapped);
                if (key === Clutter.KEY_Tab && state === 0 && next) {
                    next.grab_key_focus();
                    return Clutter.EVENT_STOP;
                }
                return Clutter.EVENT_PROPAGATE;
            });
        }
    }

    makeStarButton(task, snapshot) {
        const {status} = Storage.getTaskStarred(task.raw);
        const activate = () => this._onToggleStar(task, snapshot);
        if (status === 'duplicate' || status === 'invalid') {
            const warning = status === 'duplicate' ? 'Multiple starred tags' : 'Invalid starred tag';
            return editorButton(warning, activate, `${warning}. Set one star tag.`);
        }
        const starred = status === 'valid';
        const button = new St.Button({
            style_class: 'todo-icon-button button',
            accessible_name: starred ? 'Remove star' : 'Add star',
            can_focus: true,
            child: new St.Icon({
                icon_name: starred ? 'starred-symbolic' : 'non-starred-symbolic',
                style_class: 'system-status-icon',
            }),
        });
        button.connect('clicked', activate);
        return button;
    }

    // Cap to menu-width: typing must not widen the menu.
    capWidth(actor) {
        capWidth(actor, this._menuWidth);
    }

    makeEditorLabel(text, styleClass = '') {
        const label = new St.Label({text, style_class: styleClass});
        this.capWidth(label);
        label.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
        return label;
    }

    makeEditorEntry(name, hint, value = '') {
        const entry = new St.Entry({
            accessible_name: name,
            hint_text: hint,
            style_class: 'todo-edit-entry',
        });
        entry.set_text(value);
        entry.set_x_expand(true);
        this.capWidth(entry);
        return entry;
    }

    makeDateInputs({key, box, values, onSubmit, makeEntry}) {
        const hint = key === 'due' ? 'YYYY-MM-DD or YYYY-MM-DD at HH:MM' : 'YYYY-MM-DD';
        const entry = makeEntry(TAG_LABELS[key], hint, values.length === 1 ? values[0] : '');
        onEntryReturn(entry, onSubmit);
        box.add_child(entry);
        return {entry, getValue: () => entry.get_text().trim()};
    }

    makeTagControls(key, getRaw, onSave, onCancel, {isNew = false, rawEntry = null, staged = false} = {}) {
        const box = new St.BoxLayout({style_class: 'todo-task-editor'});
        setVerticalOrientation(box, Clutter.Orientation.VERTICAL);
        const raw = getRaw();
        const values = Storage.getTaskTagValues(raw, key);
        const duplicates = values.length > 1;
        const label = TAG_LABELS[key];
        const isDate = key === 'start' || key === 'due';
        const invalidDate = isDate && values.length === 1 &&
            !Storage.parseTaskDate(values[0], {allowTime: key === 'due'});
        const status = duplicates ? `Multiple ${key} tags`
            : invalidDate ? `Invalid ${label.toLowerCase()}` : null;
        if (status) {
            const tags = values.map(value => `@${key}(${value})`).join(', ');
            box.add_child(this.makeEditorLabel(`${status}: ${tags}`, 'todo-editor-message'));
        }
        const message = this.makeEditorLabel('', 'todo-editor-message');
        message.visible = false;
        const report = error => {
            if (error !== null) {
                message.text = error;
                message.visible = true;
            }
        };
        const save = resolveDuplicates => {
            const input = getValue();
            if (input.error) {
                report(input.error);
                return false;
            }
            const {value, companion = []} = typeof input === 'string' ? {value: input} : input;
            if (!value && !isNew) {
                report(values.length > 0
                    ? 'Enter a value, or use Clear to remove the tag.' : `Enter a ${label.toLowerCase()}.`);
                return false;
            }
            const error = onSave(value ? [...companion, {key, value, resolveDuplicates}] : undefined);
            report(error);
            return error === null;
        };
        const submitQuick = () => {
            if (duplicates) {
                report('Use Replace all or Clear all to repair these tags.');
                return false;
            }
            return save(false);
        };
        const options = {
            key, box, values, getRaw, rawEntry, onEntryReturn,
            onSubmit: submitQuick,
            makeEntry: this.makeEditorEntry.bind(this),
            makeLabel: (text, styleClass = 'todo-editor-message') => this.makeEditorLabel(text, styleClass),
            makeButton: editorButton,
        };
        const makeInputs = {
            notify: makeReminderInputs,
            repeat: makeRepeatInputs,
        }[key] ?? this.makeDateInputs;
        const {entry, getValue} = makeInputs(options);
        const draftState = () => {
            const pending = [box];
            const entries = [];
            while (pending.length > 0) {
                const actor = pending.pop();
                if (actor instanceof St.Entry) {
                    entries.push(actor.get_text());
                }
                pending.push(...actor.get_children());
            }
            return JSON.stringify([getValue(), entries]);
        };

        const actions = new St.BoxLayout({style_class: 'todo-editor-actions'});
        const saveLabel = duplicates ? 'Replace all' : staged ? 'Apply' : 'Save';
        actions.add_child(editorButton(saveLabel,
            () => save(duplicates), duplicates ? `Replace all ${key} tags` : `Save ${label.toLowerCase()}`));
        if (values.length > 0) {
            actions.add_child(editorButton(duplicates ? 'Clear all' : 'Clear',
                () => report(onSave({key, value: null, resolveDuplicates: duplicates})),
                duplicates ? `Clear all ${key} tags` : `Clear ${label.toLowerCase()}`));
        }
        actions.add_child(editorButton(staged ? 'Back' : 'Cancel', onCancel,
            `Cancel ${label.toLowerCase()} edit`));
        box.add_child(actions);
        box.add_child(message);
        const initialState = draftState();
        return {box, entry, actions, submitQuick, isDirty: () => draftState() !== initialState};
    }

    makeAddRow(categoryName, snapshot) {
        const row = new PopupMenu.PopupBaseMenuItem({activate: false, can_focus: false});
        const box = new St.BoxLayout({x_expand: true, style_class: 'todo-task-editor'});
        setVerticalOrientation(box, Clutter.Orientation.VERTICAL);
        row.add_child(box);
        const entry = this.makeEditorEntry('New task title', `Add to "${categoryName}"…`);
        box.add_child(entry);
        const onSave = (text, request) => this._onAddTask(text, categoryName, snapshot, request);

        const message = this.makeEditorLabel('', 'todo-editor-message');
        message.visible = false;
        const disclosure = new St.BoxLayout({style_class: 'todo-editor-actions'});
        let controls = null;
        for (const [key, label] of Object.entries(TAG_LABELS)) {
            disclosure.add_child(editorButton(label, () => {
                controls = this.makeTagControls(key, () => entry.get_text(),
                    request => onSave(entry.get_text(), request), () => {
                        const editorBox = controls.box;
                        controls = null;
                        editorBox.destroy();
                        disclosure.visible = true;
                        entry.grab_key_focus();
                    }, {isNew: true, rawEntry: entry});
                disclosure.visible = false;
                message.visible = false;
                box.add_child(controls.box);
                controls.entry.grab_key_focus();
            }));
        }
        box.add_child(disclosure);
        box.add_child(message);
        onEntryReturn(entry, () => {
            if (controls) {
                controls.submitQuick();
                return;
            }
            const error = onSave(entry.get_text());
            if (error !== null) {
                message.text = error;
                message.visible = true;
            }
        });
        return {row, entry};
    }

    makeTaskEditForm(raw, stageTag) {
        const form = new St.BoxLayout({style_class: 'todo-task-editor', x_expand: true});
        setVerticalOrientation(form, Clutter.Orientation.VERTICAL);
        const entry = this.makeEditorEntry('Task text', 'Task text', raw);
        entry.clutter_text.set_cursor_position(0);
        form.add_child(entry);
        const choices = new St.BoxLayout({style_class: 'todo-task-editor'});
        setVerticalOrientation(choices, Clutter.Orientation.VERTICAL);
        form.add_child(choices);
        let controls = null;
        const returnTo = trigger => {
            const box = controls.box;
            controls = null;
            box.destroy();
            choices.show();
            trigger.grab_key_focus();
        };
        const fields = Object.entries(TAG_LABELS);
        for (const group of [fields.slice(0, 2), fields.slice(2)]) {
            const actions = new St.BoxLayout({style_class: 'todo-editor-actions'});
            choices.add_child(actions);
            for (const [key, label] of group) {
                const trigger = editorButton(label, () => {
                    controls = this.makeTagControls(key, () => entry.get_text(), request => {
                        const {raw: next, error} = stageTag(entry.get_text(), request);
                        if (error) {
                            return error;
                        }
                        entry.set_text(next);
                        returnTo(trigger);
                        return null;
                    }, () => returnTo(trigger), {rawEntry: entry, staged: true});
                    choices.hide();
                    form.add_child(controls.box);
                    controls.entry.grab_key_focus();
                });
                actions.add_child(trigger);
            }
        }
        return {
            form, entry,
            isDirty: () => entry.get_text() !== raw || !!controls?.isDirty(),
            stagePendingTag: () => !controls?.isDirty() || controls.submitQuick(),
        };
    }

    makeTagEditForm(task, key, save, cancel) {
        const {box: form, entry, actions, isDirty} = this.makeTagControls(key, () => task.raw,
            save, cancel);
        form.remove_child(actions);
        return {form, entry, formActions: actions, isDirty, label: TAG_LABELS[key]};
    }
}
