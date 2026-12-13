import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {setVerticalOrientation} from './compat.js';

export function formColumn(styleClass = 'todo-management-form') {
    const box = new St.BoxLayout({style_class: styleClass, x_expand: true});
    setVerticalOrientation(box, Clutter.Orientation.VERTICAL);
    return box;
}

export function formField(label, control) {
    const field = formColumn('todo-form-field');
    field.add_child(new St.Label({text: label, style_class: 'todo-form-label'}));
    field.add_child(control);
    return field;
}

export function formChoice(title, activate) {
    const row = new St.BoxLayout({x_expand: true, style_class: 'todo-form-choice-content'});
    const name = new St.Label({text: title, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
    const value = new St.Label({style_class: 'todo-form-value', y_align: Clutter.ActorAlign.CENTER});
    value.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
    row.add_child(name);
    row.add_child(value);
    row.add_child(new St.Label({text: '›', y_align: Clutter.ActorAlign.CENTER}));
    const button = new St.Button({
        child: row,
        accessible_name: title,
        can_focus: true,
        x_expand: true,
        style_class: 'button todo-form-choice',
    });
    button.connect('clicked', activate);
    return {
        button,
        setValue(text) {
            value.text = text;
            button.accessible_name = text ? `${title}: ${text}` : title;
        },
    };
}
