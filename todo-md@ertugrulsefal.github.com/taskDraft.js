import * as Storage from './storage.js';
import {parseNotify, reminderWindow} from './reminders.js';
import {parseRepeat, validateRepeatDraft} from './repeat.js';

export const SCHEDULE_LABELS = {
    start: 'Start date',
    due: 'Due date',
    notify: 'Reminders',
    repeat: 'Repeat',
};

export function makeDraft(task, category, snapshot, focusKey) {
    const raw = task?.raw ?? '';
    const values = Object.fromEntries(Object.keys(SCHEDULE_LABELS)
        .map(key => [key, Storage.getTaskTagValues(raw, key)]));
    const start = Storage.parseTaskDate(values.start[0]);
    const due = Storage.parseTaskDate(values.due[0], {allowTime: true});
    const repeat = parseRepeat(values.repeat[0]);
    const fields = {
        start: {date: start?.date ?? ''},
        due: {date: due?.date ?? '', time: splitClock(due?.time)},
        notify: values.notify.flatMap(value => parseNotify(value).rules
            .map(({rule, text}) => rule ? {
                ...rule,
                time: splitClock(rule.time),
            } : {kind: 'invalid', original: text})),
        repeat: repeat ? {...repeat, interval: String(repeat.interval)}
            : {by: start || !due ? 'start' : 'due', interval: '1', unit: 'd', anchor: ''},
    };
    fields.repeat.enabled = !!repeat;
    const title = Storage.getTaskTitle(raw);
    return {
        task, title, category, snapshot, focusKey, section: focusKey, fields, values, repaired: {},
        initialTitle: title, initialCategory: category, initialFields: JSON.stringify(fields),
    };
}

function splitClock(time = '') {
    const [hour = '', minute = ''] = time.split(':');
    return {hour, minute};
}

export function clockValue({hour, minute}) {
    const valid = (value, max) => /^\d{1,2}$/.test(value) && Number(value) <= max;
    if (!valid(hour, 23) || !valid(minute, 59)) {
        return null;
    }
    return [hour, minute].map(value => value.padStart(2, '0')).join(':');
}

export function draftIsDirty(draft) {
    return draft.title !== draft.initialTitle || draft.category !== draft.initialCategory ||
        JSON.stringify(draft.fields) !== draft.initialFields || Object.keys(draft.repaired).length > 0;
}

export function reminderValue(rule) {
    const time = clockValue(rule.time ?? {});
    const duration = ({amount, unit}) => /^[1-9]\d*$/.test(String(amount)) ? `${amount}${unit}` : null;
    switch (rule.kind) {
    case 'fixed':
        return Storage.isDueDate(rule.date) && time ? `on=${rule.date} at ${time}` : null;
    case 'from-start': {
        const every = duration(rule.every);
        return time && every ? `from=start,time=${time},every=${every}` : null;
    }
    case 'before-due': {
        const offset = duration(rule.offset);
        const every = rule.every ? duration(rule.every) : null;
        return offset && (!rule.every || every)
            ? `before=due,offset=${offset}${every ? `,every=${every}` : ''}` : null;
    }
    default:
        return null;
    }
}

export function taskDraftText(draft) {
    let raw = Storage.replaceTaskTitle(draft.task?.raw ?? '', draft.title);
    if (raw === null) {
        return {error: draft.title.trim() ? 'Enter just the task title. Use the fields below to set its schedule.'
            : 'Enter a task title.', field: 'title'};
    }
    const {fields} = draft;
    const initial = JSON.parse(draft.initialFields);
    const changed = key => draft.repaired[key] || JSON.stringify(fields[key]) !== JSON.stringify(initial[key]);
    const values = {start: fields.start.date || null, due: fields.due.date || null};
    const {hour, minute} = fields.due.time;
    if (changed('due') && (hour || minute)) {
        const time = clockValue(fields.due.time);
        if (!values.due || !time) {
            return {error: !values.due ? 'Choose a due date for this time.'
                : 'Enter an hour from 0 to 23 and a minute from 0 to 59.', field: 'due'};
        }
        values.due += ` at ${time}`;
    }
    const update = key => {
        const next = Storage.updateTaskTagText(raw, key, values[key], {resolveDuplicates: true});
        if (next === null) {
            return {error: `Could not update ${SCHEDULE_LABELS[key].toLowerCase()} in this task.`, field: key};
        }
        raw = next;
        return null;
    };
    for (const key of ['start', 'due']) {
        if (changed(key)) {
            if (values[key] && !Storage.parseTaskDate(values[key], {allowTime: key === 'due'})) {
                return {error: 'Choose a valid date.', field: key};
            }
            const error = update(key);
            if (error) {
                return error;
            }
        }
    }
    const dates = Storage.taskDates(raw);
    if ((changed('start') || changed('due')) && dates.start && dates.due && dates.start > dates.due.date) {
        return {error: 'Choose a start date on or before the due date.', field: 'start'};
    }
    if (changed('notify')) {
        const rules = fields.notify.map(reminderValue);
        if (rules.some(value => !value)) {
            return {error: 'Complete each reminder or remove it.', field: 'notify'};
        }
        values.notify = rules.join(' & ') || null;
        const error = update('notify');
        if (error) {
            return error;
        }
    }
    if (changed('notify') || changed('start') || changed('due')) {
        const rules = Storage.getTaskTagValues(raw, 'notify').flatMap(value => parseNotify(value).rules);
        for (const {rule} of rules) {
            const error = rule ? reminderWindow(rule, dates).error
                : changed('notify') ? 'Check the amount and time in each reminder.' : null;
            if (error) {
                return {error, field: 'notify'};
            }
        }
    }
    if (changed('repeat')) {
        const {enabled, interval, unit, by, anchor} = fields.repeat;
        const basis = by === 'start' ? dates.start : dates.due?.date;
        if (enabled && (!basis || !/^[1-9]\d*$/.test(interval) || !Number.isSafeInteger(Number(interval)))) {
            return {error: basis ? 'Enter a positive repeat interval.'
                : `Choose a ${by} date for this repeat schedule.`, field: 'repeat'};
        }
        values.repeat = enabled ? `every=${interval}${unit},by=${by},anchor=${anchor || basis}` : null;
        const error = update('repeat');
        if (error) {
            return error;
        }
    }
    if (changed('repeat') || changed('start') || changed('due')) {
        const [value] = Storage.getTaskTagValues(raw, 'repeat');
        if (parseRepeat(value)) {
            const error = validateRepeatDraft(raw, value);
            if (error) {
                return {error, field: 'repeat'};
            }
        }
    }
    return {raw};
}
