import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {formColumn, formField} from './panelForm.js';
import {makeIconButton} from './sidebar.js';
import {localDateString} from './storage.js';

const dateFormat = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeZone: 'UTC'});
const monthFormat = new Intl.DateTimeFormat('en', {month: 'long', year: 'numeric', timeZone: 'UTC'});
const dayFormat = new Intl.DateTimeFormat('en', {dateStyle: 'full', timeZone: 'UTC'});
const dayMs = 86_400_000;
const minDay = Date.parse('0001-01-01');
const maxDay = Date.parse('9999-12-31');
const isoDate = day => new Date(day).toISOString().slice(0, 10);

export const displayDate = iso => iso ? dateFormat.format(new Date(iso)) : 'Not set';

export function button(label, activate, accessibleName = label) {
    const control = new St.Button({label, accessible_name: accessibleName, can_focus: true,
        style_class: 'button todo-editor-button'});
    control.connect('clicked', activate);
    return control;
}

export function line() {
    return new St.BoxLayout({x_expand: true, style_class: 'todo-schedule-line'});
}

export function entry(name, value, changed, hint = '') {
    const control = new St.Entry({accessible_name: name, hint_text: hint, x_expand: true,
        style_class: 'todo-edit-entry'});
    control.set_text(String(value));
    control.clutter_text.connect('text-changed', () => changed(control.get_text()));
    return control;
}

export function addChoices(box, label, options, get, set) {
    const row = line();
    const controls = options.map(([value, text]) => {
        const control = button(text, () => {
            controls.forEach((choice, i) => choice.set_checked(options[i][0] === value));
            set(value);
        }, `${label}: ${text}`);
        control.set_checked(get() === value);
        row.add_child(control);
        return control;
    });
    box.add_child(formField(label, row));
    return controls.find((_, i) => options[i][0] === get()) ?? controls[0];
}

export function addClock(box, label, time, changed, optional = false) {
    const row = line();
    const addPart = (name, key, limit) => {
        const control = entry(`${label} ${name.toLowerCase()}`, time[key], value => {
            time[key] = value;
            changed();
        }, key === 'hour' ? '00–23' : '00–59');
        const increment = step => {
            const value = /^\d{1,2}$/.test(time[key]) ? Math.min(Number(time[key]), limit) : 0;
            control.set_text(String((value + step + limit + 1) % (limit + 1)).padStart(2, '0'));
            if (!time[key === 'hour' ? 'minute' : 'hour']) {
                const other = key === 'hour' ? minute : hour;
                other.set_text('00');
            }
        };
        const stepper = line();
        stepper.add_child(button('−', () => increment(-1), `Decrease ${label.toLowerCase()} ${name.toLowerCase()}`));
        stepper.add_child(control);
        stepper.add_child(button('+', () => increment(1), `Increase ${label.toLowerCase()} ${name.toLowerCase()}`));
        row.add_child(formField(name, stepper));
        return control;
    };
    const hour = addPart('Hour', 'hour', 23);
    const minute = addPart('Minute', 'minute', 59);
    const field = formField(label, row);
    const reset = () => {
        hour.set_text('');
        minute.set_text('');
    };
    if (optional) {
        const clear = button('Clear time', () => {
            reset();
            hour.grab_key_focus();
        });
        clear.set_x_align(Clutter.ActorAlign.START);
        field.add_child(clear);
    }
    box.add_child(field);
    return reset;
}

export function addDatePicker(box, label, get, set, disclosures, emptyLabel = 'No date selected') {
    const row = line();
    const value = new St.Label({x_expand: true, y_align: Clutter.ActorAlign.CENTER,
        style_class: 'todo-schedule-date'});
    let calendar = null;
    const field = formField(label, row);
    const updateValue = () => {
        value.text = get() ? displayDate(get()) : emptyLabel;
        opener.accessible_name = `Choose ${label.toLowerCase()}, ${value.text}`;
        clear.visible = !!get();
    };
    const close = (focus = true) => {
        disclosures.dismiss();
        calendar.destroy();
        calendar = null;
        opener.set_checked(false);
        if (focus) {
            opener.grab_key_focus();
        }
    };
    const opener = makeIconButton(`Choose ${label.toLowerCase()}`, 'x-office-calendar-symbolic', () => {
        if (calendar) {
            disclosures.current?.();
            return;
        }
        disclosures.current?.(false);
        disclosures.current = focus => {
            disclosures.current = null;
            close(focus);
        };
        calendar = formColumn('todo-calendar');
        disclosures.present(calendar, label);
        opener.set_checked(true);
        const initial = get() || localDateString();
        render(Date.parse(initial), Date.parse(initial));
    });
    const clear = button('Clear', () => select(''), `Clear ${label.toLowerCase()}`);
    const select = date => {
        set(date);
        updateValue();
        disclosures.current?.();
        opener.grab_key_focus();
    };
    const render = (day, focusDay) => {
        calendar.destroy_all_children();
        const monthDate = new Date(day);
        monthDate.setUTCDate(1);
        const month = monthDate.getTime();
        const nav = line();
        const shift = (offset, direction) => {
            const nextMonth = new Date(month);
            nextMonth.setUTCMonth(nextMonth.getUTCMonth() + offset);
            render(nextMonth.getTime(), direction);
        };
        const monthIndex = monthDate.getUTCMonth();
        const year = monthDate.getUTCFullYear();
        const navButtons = new Map();
        const addNavigation = (glyph, name, offset, enabled) => {
            const control = button(glyph, () => shift(offset, name), name);
            control.set_reactive(enabled);
            control.set_can_focus(enabled);
            nav.add_child(control);
            if (enabled) {
                navButtons.set(name, control);
            }
        };
        addNavigation('«', 'Previous year', -12, year > 1);
        addNavigation('‹', 'Previous month', -1, year > 1 || monthIndex > 0);
        nav.add_child(new St.Label({text: monthFormat.format(monthDate), x_expand: true,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER}));
        addNavigation('›', 'Next month', 1, year < 9999 || monthIndex < 11);
        addNavigation('»', 'Next year', 12, year < 9999);
        calendar.add_child(nav);
        const weekdays = line();
        for (const name of ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']) {
            weekdays.add_child(new St.Label({text: name, x_expand: true,
                x_align: Clutter.ActorAlign.CENTER, style_class: 'todo-calendar-weekday'}));
        }
        calendar.add_child(weekdays);
        const first = month - ((monthDate.getUTCDay() + 6) % 7) * dayMs;
        const last = new Date(month);
        last.setUTCMonth(last.getUTCMonth() + 1, 0);
        let focus = navButtons.get(focusDay);
        for (let week = first; week <= last.getTime(); week += 7 * dayMs) {
            const weekRow = line();
            calendar.add_child(weekRow);
            for (let weekday = 0; weekday < 7; weekday++) {
                const shown = week + weekday * dayMs;
                const shownThisMonth = shown >= month && shown <= last.getTime();
                if (!shownThisMonth) {
                    weekRow.add_child(new St.Label({x_expand: true, style_class: 'todo-calendar-day'}));
                    continue;
                }
                const iso = isoDate(shown);
                const cell = button(String(new Date(shown).getUTCDate()), () => select(iso),
                    dayFormat.format(shown));
                cell.add_style_class_name('todo-calendar-day');
                cell.set_x_expand(true);
                cell.set_checked(iso === get());
                cell.connect('key-press-event', (_actor, event) => {
                    const offset = {[Clutter.KEY_Left]: -1, [Clutter.KEY_Right]: 1,
                        [Clutter.KEY_Up]: -7, [Clutter.KEY_Down]: 7}[event.get_key_symbol()];
                    if (offset === undefined) {
                        return Clutter.EVENT_PROPAGATE;
                    }
                    const target = shown + offset * dayMs;
                    if (target >= minDay && target <= maxDay) {
                        render(target, target);
                    }
                    return Clutter.EVENT_STOP;
                });
                if (shown === focusDay || (!focus && shown === month)) {
                    focus = cell;
                }
                weekRow.add_child(cell);
            }
        }
        const calendarActions = line();
        const today = button('Today', () => select(localDateString()), `Set ${label.toLowerCase()} to today`);
        calendarActions.add_child(today);
        calendarActions.add_child(button('Close calendar', () => disclosures.current?.()));
        calendar.add_child(calendarActions);
        focus.grab_key_focus();
    };
    row.add_child(value);
    row.add_child(opener);
    row.add_child(clear);
    updateValue();
    box.add_child(field);
    return opener;
}
