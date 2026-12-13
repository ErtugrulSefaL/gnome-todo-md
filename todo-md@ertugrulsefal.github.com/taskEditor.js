import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {formChoice, formColumn, formField} from './panelForm.js';
import {addChoices, addClock, addDatePicker, button, displayDate, entry, line} from './scheduleControls.js';
import {formatReminderTime, parseReminderRule, reminderWindow} from './reminders.js';
import {clockValue, reminderValue, SCHEDULE_LABELS} from './taskDraft.js';

const REMINDER_TYPES = [
    ['fixed', 'On a date'],
    ['from-start', 'From start'],
    ['before-due', 'Before due'],
];
const DURATION_UNITS = [['m', 'Minutes'], ['h', 'Hours'], ['d', 'Days']];
const displayTaskCategory = name => name || 'Unnamed category';

function reminderDefaults(kind) {
    const time = {hour: '09', minute: '00'};
    if (kind === 'fixed') {
        return {kind, date: '', time};
    }
    if (kind === 'from-start') {
        return {kind, time, every: {amount: '1', unit: 'd'}};
    }
    return {kind, offset: {amount: '1', unit: 'h'}, every: null};
}

function scheduleMessage(text, styleClass = 'todo-form-value') {
    const label = new St.Label({text, style_class: styleClass});
    label.clutter_text.set_line_wrap(true);
    return label;
}

function durationLabel({amount, unit}) {
    const word = {m: 'minute', h: 'hour', d: 'day', mo: 'month'}[unit];
    return `${amount || '…'} ${word}${Number(amount) === 1 ? '' : 's'}`;
}

function describeReminder(rule) {
    const time = clockValue(rule.time ?? {});
    switch (rule.kind) {
    case 'fixed':
        return rule.date && time ? `${displayDate(rule.date)} at ${time}` : 'Choose a date and time';
    case 'from-start':
        return `Every ${durationLabel(rule.every)} from start at ${time ?? '…'}`;
    case 'before-due':
        return `${durationLabel(rule.offset)} before due${rule.every
            ? ` · Every ${durationLabel(rule.every)}` : ''}`;
    default:
        return 'Invalid reminder · Remove or choose a type';
    }
}

function addDuration(box, label, duration, changed, units = DURATION_UNITS) {
    const amount = entry(label, duration.amount, value => {
        duration.amount = value;
        changed();
    }, 'Amount');
    box.add_child(formField(label, amount));
    if (units.length > 1) {
        addChoices(box, `${label} unit`, units, () => duration.unit, unit => {
            duration.unit = unit;
            changed();
        });
    }
    return amount;
}

function reminderControls(box, {notify: rules, start, due}, changed, disclosures) {
    const list = formColumn();
    box.add_child(list);
    const add = button('Add reminder', () => {
        rules.push(reminderDefaults('fixed'));
        changed();
        render(rules.length - 1);
    });
    box.add_child(add);
    const render = (focusIndex = -1) => {
        disclosures.current?.(false);
        list.destroy_all_children();
        let focus = add;
        rules.forEach((rule, index) => {
            const card = formColumn('todo-schedule-group');
            const header = line();
            const label = new St.Label({text: `Reminder ${index + 1}`,
                x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'todo-form-label'});
            header.add_child(label);
            header.add_child(button('Remove', () => {
                rules.splice(index, 1);
                changed();
                render(Math.min(index, rules.length - 1));
            }, `Remove reminder ${index + 1}`));
            card.add_child(header);
            const summary = scheduleMessage(describeReminder(rule));
            card.add_child(summary);
            const next = scheduleMessage('');
            card.add_child(next);
            const updatePreview = () => {
                const value = reminderValue(rule);
                const parsed = value && parseReminderRule(value).rule;
                const dates = {start: start.date, due: due.date
                    ? {date: due.date, time: clockValue(due.time)} : null};
                const window = parsed && reminderWindow(parsed, dates);
                next.text = window ? window.error ?? (window.next === null
                    ? 'No upcoming reminder' : `Next ${formatReminderTime(window.next)}`) : '';
                next.visible = !!next.text;
            };
            const update = () => {
                summary.text = describeReminder(rule);
                updatePreview();
                changed();
            };
            updatePreview();
            const type = addChoices(card, 'Reminder type', REMINDER_TYPES, () => rule.kind, kind => {
                if (kind !== rule.kind) {
                    rules[index] = reminderDefaults(kind);
                    changed();
                    render(index);
                }
            });
            if (focusIndex === index) {
                focus = type;
            }
            if (rule.kind === 'fixed') {
                addDatePicker(card, 'Reminder date', () => rule.date, date => {
                    rule.date = date;
                    update();
                }, disclosures);
                addClock(card, 'Reminder time', rule.time, update);
            } else if (rule.kind === 'from-start') {
                addClock(card, 'Reminder time', rule.time, update);
                addDuration(card, 'Every (days)', rule.every, update, [['d', 'Days']]);
            } else if (rule.kind === 'before-due') {
                addDuration(card, 'Before due', rule.offset, update);
                addChoices(card, 'Send again', [[false, 'Once'], [true, 'At intervals']],
                    () => !!rule.every, enabled => {
                        if (enabled !== !!rule.every) {
                            rule.every = enabled ? {amount: '1', unit: 'd'} : null;
                            update();
                            render(index);
                        }
                    });
                if (rule.every) {
                    addDuration(card, 'Reminder interval', rule.every, update);
                }
            }
            list.add_child(card);
        });
        if (focusIndex >= 0 || rules.length === 0) {
            focus.grab_key_focus();
        }
    };
    render();
    return add;
}

function repeatControls(box, repeat, changed, disclosures) {
    const options = formColumn();
    const render = focus => {
        disclosures.current?.(false);
        options.destroy_all_children();
        if (repeat.enabled) {
            options.add_child(scheduleMessage('Completing the task schedules its next occurrence.'));
            addChoices(options, 'Repeat by', [['start', 'Start date'], ['due', 'Due date']],
                () => repeat.by, by => { repeat.by = by; changed(); });
            const amount = entry('Repeat interval', repeat.interval, value => {
                repeat.interval = value;
                changed();
            }, 'Amount');
            options.add_child(formField('Repeat every', amount));
            addChoices(options, 'Repeat unit', [['d', 'Days'], ['mo', 'Months']],
                () => repeat.unit, unit => { repeat.unit = unit; changed(); });
            addDatePicker(options, 'Anchor date', () => repeat.anchor, date => {
                repeat.anchor = date;
                changed();
            }, disclosures, 'Use the selected start or due date');
            if (focus) {
                amount.grab_key_focus();
            }
        }
    };
    const mode = addChoices(box, 'Repeat', [[false, 'No repeat'], [true, 'Repeats']],
        () => repeat.enabled, enabled => {
            if (enabled !== repeat.enabled) {
                repeat.enabled = enabled;
                changed();
                render(enabled);
            }
        });
    box.add_child(options);
    render(false);
    return mode;
}

export function makeTaskEditor(draft, categories, notice) {
    const form = formColumn();
    const noticeLabel = notice ? scheduleMessage(notice, 'todo-editor-message') : null;
    if (noticeLabel) {
        form.add_child(noticeLabel);
    }
    const overview = formColumn('todo-task-overview');
    form.add_child(overview);
    const title = entry('Task title', draft.title, value => { draft.title = value; }, 'Enter a task title');
    overview.add_child(formField('Task title', title));

    if (draft.task) {
        title.clutter_text.set_cursor_position(0);
    }
    const group = formColumn('todo-form-group');
    overview.add_child(group);
    const {fields} = draft;
    const choices = {};
    let calendarStateChanged = () => {};
    const disclosures = {
        current: null,
        present(calendar, label) {
            noticeLabel?.hide();
            details.hide();
            form.add_child(calendar);
            calendarStateChanged(label);
        },
        dismiss() {
            noticeLabel?.show();
            details.show();
            calendarStateChanged(null);
        },
    };
    const summary = key => {
        const values = draft.values[key] ?? [];
        if (values.length > 1 && !draft.repaired[key]) {
            return 'Multiple values';
        }
        switch (key) {
        case 'category':
            return draft.category === null ? 'Choose a category' : displayTaskCategory(draft.category);
        case 'start':
        case 'due': {
            const {date, time} = fields[key];
            return date ? [displayDate(date), time && clockValue(time)].filter(Boolean).join(' · ')
                : values.length && !draft.repaired[key] ? 'Invalid date' : 'Not set';
        }
        case 'notify':
            return fields.notify.length === 1 ? describeReminder(fields.notify[0])
                : fields.notify.length ? `${fields.notify.length} reminders` : 'None';
        case 'repeat':
            return fields.repeat.enabled
                ? `Every ${durationLabel({amount: fields.repeat.interval, unit: fields.repeat.unit})} · ${fields.repeat.by}`
                : values.length && !draft.repaired[key] ? 'Invalid repeat' : 'No repeat';
        default:
            return '';
        }
    };
    const refresh = key => choices[key]?.setValue(summary(key));
    const addChoice = (key, label) => {
        choices[key] = formChoice(label, () => showDetail(key));
        refresh(key);
        group.add_child(choices[key].button);
    };
    let details = null;
    const back = () => {
        const key = draft.section;
        draft.section = null;
        disclosures.current?.(false);
        details?.destroy();
        details = null;
        overview.show();
        (choices[key]?.button ?? title).grab_key_focus();
    };
    const showDetail = (key, focus = true) => {
        if (!choices[key]) {
            return false;
        }
        if (details && draft.section === key) {
            details.get_first_child().grab_key_focus();
            return true;
        }
        disclosures.current?.(false);
        details?.destroy();
        draft.section = key;
        details = formColumn();
        overview.hide();
        form.add_child(details);
        const backButton = button('‹ Task details', back, 'Back to task details');
        backButton.set_x_align(Clutter.ActorAlign.START);
        details.add_child(backButton);
        if (key === 'category') {
            const list = formColumn('todo-form-group');
            for (const category of categories) {
                const label = new St.Label({text: displayTaskCategory(category)});
                label.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
                const choice = new St.Button({child: label, accessible_name: displayTaskCategory(category),
                    can_focus: true, x_expand: true, style_class: 'button todo-form-choice'});
                choice.set_checked(draft.category === category);
                choice.connect('clicked', () => {
                    draft.category = category;
                    refresh(key);
                    back();
                });
                list.add_child(choice);
            }
            details.add_child(formField('Add to category', list));
            if (focus) {
                list.get_first_child()?.grab_key_focus();
            }
            return true;
        }
        const values = draft.values[key];
        const warning = values.length > 1 ? 'This task has multiple stored values. Editing this section replaces them.'
            : summary(key).startsWith('Invalid') ? 'This task has an invalid stored value. Set a new value or clear it.'
                : null;
        if (warning && !draft.repaired[key]) {
            details.add_child(scheduleMessage(warning, 'todo-editor-message'));
        }
        const changed = () => {
            draft.repaired[key] = true;
            refresh(key);
        };
        let first;
        if (key === 'start' || key === 'due') {
            const date = fields[key];
            let resetClock;
            first = addDatePicker(details, SCHEDULE_LABELS[key], () => date.date, value => {
                date.date = value;
                if (!value && date.time) {
                    resetClock?.();
                }
                changed();
            }, disclosures);
            if (date.time) {
                resetClock = addClock(details, 'Due time (optional)', date.time, changed, true);
            }
            if (warning && !date.date) {
                details.add_child(button('Clear stored date', () => { changed(); back(); }));
            }
        } else if (key === 'notify') {
            first = reminderControls(details, fields, changed, disclosures);
        } else {
            first = repeatControls(details, fields.repeat, changed, disclosures);
            if (warning && !fields.repeat.enabled) {
                details.add_child(button('Clear stored repeat', () => { changed(); back(); }));
            }
        }
        if (focus) {
            first.grab_key_focus();
        }
        return true;
    };

    if (!draft.task) {
        addChoice('category', 'Add to category');
    }
    for (const [key, label] of Object.entries(SCHEDULE_LABELS)) {
        addChoice(key, label);
    }
    const initialSection = draft.section;
    return {
        form, entry: title,
        onCalendarState(callback) {
            calendarStateChanged = callback;
        },
        focus(key = initialSection) {
            if (key === 'title') {
                if (details) {
                    back();
                }
                title.grab_key_focus();
                return true;
            }
            return showDetail(key);
        },
        closeCalendar: () => disclosures.current?.(),
        escape() {
            if (disclosures.current) {
                disclosures.current();
                return true;
            }
            if (details) {
                back();
                return true;
            }
            return false;
        },
    };
}
