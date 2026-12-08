import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {UUID, actors, assert, click, control, entryHasFocus, press, read, smoke, until, write} from './saved-views-shell.js';

const identity = ' @notifyid(0a000000-0000-4000-8000-000000000001)';
const date = ' @due(2090-12-05 at 17:30)';
const repeat = ' @repeat(every=1d,by=due,anchor=2090-12-05)';
const initial = [
    '# Overlay editor fixture',
    '## Work',
    `  -  [ ]  Twin${date} @notify(before=due,offset=2h)${repeat}${identity} @unrelated(keep)`,
    '- [ ] Editor sample @unrelated(keep)',
    '## Home',
    '- [ ] Twin @due(2090-12-12)',
    '',
].join('\r\n');

function taskRow(ext, index) {
    return actors(ext._contentSection.actor).find(actor => actor._todoIndex === index);
}

function field(dialog, name) {
    return actors(dialog).find(actor => actor instanceof St.Entry && actor.accessible_name === name);
}

function focusedTag(ext, index, name) {
    const row = taskRow(ext, index);
    return row && control(row, name)?.has_key_focus();
}

async function settle(ext, expected = read()) {
    await until(() => !ext._file.pending && ext._file.read().raw === expected,
        'The file monitor did not settle');
    assert(read() === expected, 'The isolated Markdown bytes changed unexpectedly');
}

async function expectOverlay(ext, heading, entryName) {
    const menu = ext._indicator.menu;
    await until(() => ext._management.actor?.mapped && ext._management.actor.has_allocation(),
        `${heading} did not open inside the popup`);
    const dialog = ext._management.actor;
    const area = ext._menu._taskArea;
    const taskScroll = ext._scrollWrapper;
    const [x, y] = dialog.get_transformed_position();
    const [width, height] = dialog.get_transformed_size();
    const [areaX, areaY] = area.get_transformed_position();
    const [areaWidth, areaHeight] = area.get_transformed_size();
    assert(menu.isOpen && menu.box.contains(area) && area.contains(dialog) &&
        x >= areaX - 1 && y >= areaY - 1 &&
        x + width <= areaX + areaWidth + 1 && y + height <= areaY + areaHeight + 1,
    'The editor escaped the open popup task area');
    assert(taskScroll.get_effect('todo-management-blur') instanceof Shell.BlurEffect &&
        !ext._menu.header.get_effect('todo-management-blur') &&
        !ext._sidebar.bar.get_effect('todo-management-blur'), 'Only the underlying task area should have blur');
    assert(!actors(taskScroll).some(actor => actor.can_focus),
        'A background task can take keyboard focus during editing');
    assert(actors(dialog).some(actor => actor.text === heading), `Missing the editor heading ${heading}`);
    assert(entryHasFocus(field(dialog, entryName)), `The editor did not focus ${entryName}`);
    return dialog;
}

async function expectClosed(ext, expected) {
    await until(() => !ext._management.actor && ext._indicator.menu.isOpen,
        'Closing the editor did not leave Todo MD open');
    assert(!ext._scrollWrapper.get_effect('todo-management-blur'), 'Closing the editor left the task area blurred');
    await settle(ext, expected);
}

async function openTaskEditor(ext, keyboard, index, heading) {
    await settle(ext);
    let row = taskRow(ext, index);
    assert(row, `Task line ${index} did not appear`);
    click(row, 'Task actions');
    row = taskRow(ext, index);
    const edit = control(row, 'Edit task');
    assert(edit?.mapped, 'The task action did not expose Edit task');
    edit.grab_key_focus();
    await press(keyboard, Clutter.KEY_Return);
    return expectOverlay(ext, heading, 'Task text');
}

async function openTagEditor(ext, keyboard, index, trigger, heading, field) {
    await settle(ext);
    const tag = control(taskRow(ext, index), trigger);
    assert(tag?.mapped, `The task is missing its ${trigger} action`);
    tag.grab_key_focus();
    await press(keyboard, Clutter.KEY_Return);
    return expectOverlay(ext, heading, field);
}

export async function run() {
    await until(() => Main.extensionManager.lookup(UUID)?.stateObj?._indicator,
        'The candidate did not load');
    const ext = Main.extensionManager.lookup(UUID).stateObj;
    await smoke();
    write(initial);
    await settle(ext, initial);

    const keyboard = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const {menu} = ext._indicator;
    menu.open(false);
    await until(() => menu.isOpen && taskRow(ext, 3)?.mapped, 'The Todo MD popup did not open');
    const rail = ext._sidebar.list;

    let dialog = await openTaskEditor(ext, keyboard, 3, 'Edit task · Editor sample');
    const text = control(dialog, 'Task text');
    assert(text.get_text() === 'Editor sample @unrelated(keep)', 'Task editor did not load the authored task text');
    text.set_text('Editor sample renamed @unrelated(keep)');
    click(dialog, 'Due date');
    const dateEntry = field(dialog, 'Due date');
    assert(entryHasFocus(dateEntry), 'Opening a missing due tag did not focus its input');
    dateEntry.set_text('2090-02-31');
    click(dialog, 'Save due date');
    assert(read() === initial && actors(dialog).some(actor => actor.mapped && /YYYY-MM-DD/.test(actor.text ?? '')),
        'The invalid date changed live bytes or had no validation message');
    dateEntry.set_text('2090-12-15');
    click(dialog, 'Save due date');
    assert(read() === initial && control(dialog, 'Task text').get_text().includes('@due(2090-12-15)'),
        'The added tag was not staged together with the task text');
    click(dialog, 'Save');
    const renamed = initial.replace('Editor sample @unrelated(keep)',
        'Editor sample renamed @unrelated(keep) @due(2090-12-15)');
    await expectClosed(ext, renamed);
    await until(() => focusedTag(ext, 3, 'Task actions'),
        'Saving did not return focus to the originating task actions');
    assert(read().includes(identity), 'Saving a task changed another task’s reminder identity');
    console.log('Phase 17 editors: full edit, validation, staged missing tag and exact write passed');

    dialog = await openTagEditor(ext, keyboard, 2, /^Edit due date:/, 'Edit due date · Twin', 'Due date');
    assert(control(dialog, 'Due date').get_text() === '2090-12-05 at 17:30',
        'The shortcut loaded the due tag from the wrong twin');
    control(dialog, 'Due date').set_text('2090-12-06 at 18:45');
    await press(keyboard, Clutter.KEY_Escape);
    await expectClosed(ext, renamed);
    await until(() => focusedTag(ext, 2, /^Edit due date:/),
        'Escape did not return focus to the originating due tag');

    dialog = await openTagEditor(ext, keyboard, 2, /^Edit due date:/, 'Edit due date · Twin', 'Due date');
    control(dialog, 'Due date').set_text('2090-12-06 at 18:45');
    await press(keyboard, Clutter.KEY_Return);
    const changedDue = renamed.replace(date, ' @due(2090-12-06 at 18:45)');
    await expectClosed(ext, changedDue);
    await until(() => focusedTag(ext, 2, /^Edit due date:/),
        'Saving did not return focus to the updated due tag');
    assert(read().includes(identity) && read().includes('## Home\r\n- [ ] Twin @due(2090-12-12)'),
        'Direct tag save changed reminder identity or updated the other twin');

    dialog = await openTagEditor(ext, keyboard, 2, /^Edit reminders:/, 'Edit reminders · Twin', 'Reminder rule');
    click(dialog, 'Remove reminder rule');
    click(rail, 'Category: Home');
    const keepEditing = control(dialog, 'Keep editing');
    assert(keepEditing?.has_key_focus() && read() === changedDue,
        'Removing a reminder rule did not protect its unsaved draft on list change');
    click(dialog, 'Keep editing');
    assert(ext._management.actor === dialog && dialog.contains(global.stage.get_key_focus()) &&
        !field(dialog, 'Reminder rule') && control(rail, 'All tasks').checked,
    'Continuing after removing the focused input lost the reminder editor or its focus');
    click(dialog, 'Cancel reminders edit');
    await expectClosed(ext, changedDue);

    dialog = await openTaskEditor(ext, keyboard, 2, 'Edit task · Twin');
    control(dialog, 'Task text').set_text(control(dialog, 'Task text').get_text()
        .replace('Twin', 'Rejected local revision'));
    const external = changedDue.replace('# Overlay editor fixture', '# Updated externally');
    write(external);
    click(dialog, 'Save');
    assert(read() === external && ext._management.actor === dialog &&
        actors(dialog).some(actor => actor.mapped && /file (changed|is loading)/i.test(actor.text ?? '')),
    'A stale editor overwrote an external change or closed without a conflict');
    click(dialog, 'Cancel');
    await expectClosed(ext, external);
    console.log('Phase 17 editors: dedicated shortcut, save/cancel focus and guarded stale write passed');

    click(rail, 'View: Daily');
    dialog = await openTagEditor(ext, keyboard, 2, /^Edit repeat:/, 'Edit repeat · Twin', 'Repeat interval');
    click(dialog, 'Clear repeat');
    await expectClosed(ext, external.replace(repeat, ''));
    await until(() => !taskRow(ext, 2) && control(rail, 'View: Daily')?.has_key_focus(),
        'The task stayed in its filter, or focus did not fall back to the selected view');
    console.log('Phase 17 editors: removing a tag refreshes the filter and returns active view focus');
    console.log('PHASE17_EDITORS_OK');
}
